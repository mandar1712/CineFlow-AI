// Renders an editing plan to MP4 inside the browser with ffmpeg.wasm (FFmpeg compiled to
// WebAssembly; runs in a Web Worker, nothing is uploaded anywhere).
//
// It reuses the desktop renderer's filter graphs from shared/render/graph.js, so motion,
// transitions, looks, titles, fades and music come out the same. Differences from desktop:
// - The browser build is FFmpeg 5.1, single-threaded, with files kept in memory, so the
//   arguments are adapted (toWasmArgs) and encoder presets are faster (WASM_ENCODE).
// - Photos are decoded and cover-cropped by the browser first (photoPrep.js).
// - Files are deleted from FFmpeg's memory as soon as each pass no longer needs them.

import { FFmpeg } from '@ffmpeg/ffmpeg'
import coreURL from '@ffmpeg/core?url'
import wasmURL from '@ffmpeg/core/wasm?url'
import { FONT_FILE_NAME, chunkArgs, chunkGraph, chunkTimeline, finalArgs, finalGraph, frameTimeline, oversampleFor } from '../../../shared/render/graph.js'
import { preparePhoto } from './photoPrep.js'

/** Encoder settings for the browser: intermediates favour speed, the final file is a normal H.264/AAC MP4. */
export const WASM_ENCODE = {
  chunk: ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '14', '-pix_fmt', 'yuv420p'],
  final: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'],
  audio: ['-c:a', 'aac', '-b:a', '160k'],
}

export const WASM_PREVIEW_ENCODE = {
  chunk: ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-pix_fmt', 'yuv420p'],
  final: ['-c:v', 'libx264', '-preset', 'superfast', '-crf', '27', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'],
  audio: ['-c:a', 'aac', '-b:a', '96k'],
}

export class RenderCancelled extends Error {
  constructor() {
    super('Rendering was cancelled.')
    this.name = 'RenderCancelled'
  }
}

/** Adapts desktop FFmpeg arguments to the browser build (FFmpeg 5.1, no pipes, one thread). */
export function toWasmArgs(args) {
  const out = []
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === '-/filter_complex') out.push('-filter_complex_script')
    else if (arg === '-progress' || arg === '-threads' || arg === '-x264-params') i += 1
    else if (arg === '-nostats') continue
    else out.push(arg)
  }
  return out
}

let loading = null
const logListeners = new Set()

/** Loads FFmpeg.wasm once (about 32 MB, cached by the browser afterwards). */
export function loadFFmpeg() {
  if (!loading) {
    loading = (async () => {
      const ffmpeg = new FFmpeg()
      ffmpeg.on('log', (event) => logListeners.forEach((listener) => listener(event)))
      const started = performance.now()
      await ffmpeg.load({ coreURL, wasmURL })
      return { ffmpeg, loadSeconds: (performance.now() - started) / 1000 }
    })()
    loading.catch(() => {
      loading = null
    })
  }
  return loading
}

/** Stops FFmpeg immediately (used to cancel). The next render loads it again. */
export async function terminateFFmpeg() {
  const current = loading
  loading = null
  if (current) (await current.catch(() => null))?.ffmpeg.terminate()
}

export function onFFmpegLog(listener) {
  logListeners.add(listener)
  return () => logListeners.delete(listener)
}

/** Runs one FFmpeg command and keeps the last log lines for error messages. */
async function run(ffmpeg, args) {
  const tail = []
  const off = onFFmpegLog(({ message }) => {
    tail.push(message)
    if (tail.length > 40) tail.shift()
  })
  try {
    const code = await ffmpeg.exec(toWasmArgs(args))
    if (code !== 0) {
      const detail = tail.filter((line) => line && !/^\s*frame=/.test(line)).slice(-3).join(' ').trim()
      throw new Error(`FFmpeg failed (code ${code})${detail ? `: ${detail}` : ''}`)
    }
  } finally {
    off()
  }
}

/**
 * Renders `plan` (use previewPlan() first for a preview) to an MP4.
 * @param {object} plan validated editing plan
 * @param {{ photo: (id: string) => Promise<Blob>, music: () => Promise<Blob|null>, font: () => Promise<Uint8Array|null> }} media
 * @param {{ encode?, onProgress?: (state: { progress: number, stage: string }) => void, isCancelled?: () => boolean }} options
 * @returns {Promise<{ data: Uint8Array, duration: number|null, timings: Array<{ stage: string, seconds: number }>, warnings: string[] }>}
 */
export async function renderPlan(plan, media, { encode = WASM_ENCODE, onProgress = () => {}, isCancelled = () => false } = {}) {
  const { ffmpeg } = await loadFFmpeg()
  const timeline = frameTimeline(plan)
  const chunks = chunkTimeline(timeline)
  const { width: W, height: H, fps } = plan.output
  const os = oversampleFor(H, W)
  const photoW = Math.max(2, Math.round((W * os) / 2) * 2)
  const photoH = Math.max(2, Math.round((H * os) / 2) * 2)
  const timings = []
  const warnings = []
  const written = new Set()
  const write = async (name, data) => {
    await ffmpeg.writeFile(name, data)
    written.add(name)
  }
  const remove = async (name) => {
    if (!written.delete(name)) return
    await ffmpeg.deleteFile(name).catch(() => {})
  }
  const check = () => {
    if (isCancelled()) throw new RenderCancelled()
  }

  const totalWork = chunks.reduce((sum, c) => sum + c.frames, 0) + timeline.total
  let done = 0
  let passFrames = 0
  let stage = 'Preparing'
  const offProgress = ((handler) => {
    ffmpeg.on('progress', handler)
    return () => ffmpeg.off('progress', handler)
  })(({ time }) => {
    // `time` is the output position in microseconds.
    if (!(time > 0)) return
    const frames = Math.min(passFrames, Math.round((time / 1e6) * fps))
    onProgress({ progress: Math.min(0.99, (done + frames) / totalWork), stage })
  })

  try {
    let textFiles = []
    if (plan.overlays.length) {
      const font = await media.font()
      if (font) {
        // writeFile hands the buffer to the worker (it becomes unusable here), so pass a copy:
        // the caller keeps the font for the next render.
        await write(FONT_FILE_NAME, new Uint8Array(font))
        textFiles = []
        for (const [i, overlay] of plan.overlays.entries()) {
          const name = `title-${i}.txt`
          await write(name, new TextEncoder().encode(overlay.text))
          textFiles.push(name)
        }
      } else {
        warnings.push('The title font could not be loaded, so text overlays were left out.')
      }
    }

    const chunkFiles = []
    for (const chunk of chunks) {
      check()
      const first = chunk.items[0].index + 1
      const last = chunk.items[chunk.items.length - 1].index + 1
      stage = `Preparing photos ${first}–${last}`
      onProgress({ progress: Math.min(0.99, done / totalWork), stage })
      let started = performance.now()
      const names = []
      for (const [k, item] of chunk.items.entries()) {
        check()
        const name = `p${chunk.index}-${k}.jpg`
        await write(name, await preparePhoto(await media.photo(item.clip.photoId), photoW, photoH))
        names.push(name)
      }
      timings.push({ stage: `Photos ${first}–${last} prepared`, seconds: (performance.now() - started) / 1000 })

      stage = `Rendering clips ${first}–${last} of ${plan.clips.length}`
      onProgress({ progress: Math.min(0.99, done / totalWork), stage })
      started = performance.now()
      const graph = `chunk-${chunk.index}.txt`
      const output = `chunk-${chunk.index}.mp4`
      await write(graph, chunkGraph(timeline, chunk, plan.output))
      passFrames = chunk.frames
      await run(ffmpeg, chunkArgs(names, graph, output, fps, encode))
      written.add(output)
      check()
      timings.push({ stage: `Clips ${first}–${last} rendered (${chunk.frames} frames)`, seconds: (performance.now() - started) / 1000 })
      for (const name of [...names, graph]) await remove(name)
      done += chunk.frames
      chunkFiles.push(output)
    }

    stage = plan.audio.musicId ? 'Adding music, titles and fades, encoding the MP4' : 'Adding titles and fades, encoding the MP4'
    onProgress({ progress: Math.min(0.99, done / totalWork), stage })
    let started = performance.now()
    const music = plan.audio.musicId ? await media.music() : null
    let musicName = null
    if (music) {
      musicName = 'music.audio'
      await write(musicName, new Uint8Array(await music.arrayBuffer()))
    }
    await write('final.txt', finalGraph(plan, timeline, chunks, { textFiles, hasMusic: Boolean(musicName) }))
    passFrames = timeline.total
    await run(ffmpeg, finalArgs(chunkFiles, musicName, 'final.txt', 'output.mp4', { fps, duration: plan.output.duration }, encode))
    written.add('output.mp4')
    check()
    timings.push({ stage: `Final pass (${timeline.total} frames)`, seconds: (performance.now() - started) / 1000 })

    started = performance.now()
    let duration = null
    try {
      await ffmpeg.ffprobe(['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', 'output.mp4', '-o', 'probe.txt'])
      written.add('probe.txt')
      duration = Number(new TextDecoder().decode(await ffmpeg.readFile('probe.txt')).trim())
    } catch {
      duration = null
    }
    if (duration != null && !(Math.abs(duration - plan.output.duration) < 0.2)) {
      throw new Error(`The rendered file does not look right (duration ${duration}s instead of ${plan.output.duration}s).`)
    }
    const data = await ffmpeg.readFile('output.mp4')
    onProgress({ progress: 1, stage: 'Finished' })
    return { data, duration, timings, warnings }
  } finally {
    offProgress()
    for (const name of [...written]) await remove(name)
  }
}
