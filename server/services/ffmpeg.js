// FFmpeg / FFprobe access. Every call uses spawn() with an argument array and no
// shell, so file names and user text can never be interpreted as commands.

import { spawn } from 'node:child_process'
import { createSerialQueue } from '../lib/fsutil.js'

export class ToolError extends Error {
  constructor(code, message, stderr = '') {
    super(message)
    this.name = 'ToolError'
    this.code = code
    this.stderr = stderr
  }
}

/**
 * Runs a program and collects its output. Rejects with ToolError on spawn failure or timeout.
 * stdout is text unless `binary` is set (then it is a Buffer, e.g. raw video frames).
 */
export function runTool(command, args, { timeoutMs = 60_000, maxOutputBytes = 8 * 1024 * 1024, binary = false } = {}) {
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn(command, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      reject(new ToolError('SPAWN_FAILED', error.message))
      return
    }
    const stdout = []
    const stderr = []
    let size = 0
    let settled = false
    const finish = (fn) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      fn()
    }
    const collect = (bucket) => (chunk) => {
      size += chunk.length
      if (size > maxOutputBytes) {
        child.kill()
        finish(() => reject(new ToolError('OUTPUT_TOO_LARGE', `${command} produced too much output.`)))
        return
      }
      bucket.push(chunk)
    }
    const timer = setTimeout(() => {
      child.kill()
      finish(() => reject(new ToolError('TIMEOUT', `${command} did not finish within ${Math.round(timeoutMs / 1000)}s.`)))
    }, timeoutMs)

    child.stdout.on('data', collect(stdout))
    child.stderr.on('data', collect(stderr))
    child.on('error', (error) => {
      const code = error.code === 'ENOENT' ? 'NOT_FOUND' : 'SPAWN_FAILED'
      finish(() => reject(new ToolError(code, error.message)))
    })
    child.on('close', (code) => {
      const out = Buffer.concat(stdout)
      finish(() => resolve({ code, stdout: binary ? out : out.toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8') }))
    })
  })
}

async function detect(command) {
  try {
    const { code, stdout } = await runTool(command, ['-hide_banner', '-version'], { timeoutMs: 15_000 })
    if (code !== 0) return { available: false, command, version: null, error: `Exited with code ${code}` }
    const match = stdout.match(/version\s+(\S+)/)
    return { available: true, command, version: match ? match[1] : 'unknown', error: null }
  } catch (error) {
    return {
      available: false,
      command,
      version: null,
      error: error.code === 'NOT_FOUND' ? `"${command}" was not found. Install FFmpeg and add it to PATH, or set the path in .env.` : error.message,
    }
  }
}

function rotationOf(stream) {
  const matrix = stream.side_data_list?.find((d) => d.rotation != null)
  const raw = matrix?.rotation ?? stream.tags?.rotate
  const value = Number(raw)
  return Number.isFinite(value) ? ((Math.round(value) % 360) + 360) % 360 : 0
}

export function createMediaTools({ ffmpegPath, ffprobePath }) {
  let status = null
  let filters = null
  const queue = createSerialQueue()

  async function refreshStatus() {
    const [ffmpeg, ffprobe] = await Promise.all([detect(ffmpegPath), detect(ffprobePath)])
    status = { ffmpeg, ffprobe, checkedAt: Date.now() }
    filters = null
    return status
  }

  /**
   * Whether this FFmpeg build has a filter. Some minimal builds lack drawtext (no FreeType).
   * The list is read once and cached; if it cannot be read, the filter is assumed to exist.
   */
  async function hasFilter(name) {
    if (!filters) {
      try {
        const { code, stdout } = await runTool(ffmpegPath, ['-hide_banner', '-filters'], { timeoutMs: 15_000 })
        filters = code === 0 ? new Set([...stdout.matchAll(/^\s*[.A-Z|]{2,3}\s+(\w+)\s/gm)].map((m) => m[1])) : new Set()
      } catch {
        filters = new Set()
      }
    }
    return filters.size === 0 || filters.has(name)
  }

  async function getStatus({ refresh = false } = {}) {
    if (!status || refresh) await refreshStatus()
    return status
  }

  async function requireTools() {
    const current = await getStatus()
    if (!current.ffprobe.available || !current.ffmpeg.available) {
      // Re-check once in case FFmpeg was installed after the server started.
      const fresh = await refreshStatus()
      if (!fresh.ffprobe.available || !fresh.ffmpeg.available) {
        throw new ToolError('FFMPEG_UNAVAILABLE', 'FFmpeg and FFprobe are required to import media but were not found.')
      }
    }
  }

  /** Reads stream and format metadata. Throws ToolError('PROBE_FAILED') for unreadable files. */
  async function probe(file) {
    await requireTools()
    const { code, stdout, stderr } = await queue(() =>
      runTool(ffprobePath, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { timeoutMs: 30_000 }),
    )
    let data
    try {
      data = JSON.parse(stdout)
    } catch {
      data = null
    }
    if (code !== 0 || !data || !Array.isArray(data.streams)) {
      throw new ToolError('PROBE_FAILED', 'FFprobe could not read the file.', stderr)
    }
    return data
  }

  /** Summarises an image probe: codec and display dimensions (EXIF/display rotation applied). */
  function describeImage(data) {
    const stream = data.streams.find((s) => s.codec_type === 'video')
    if (!stream || !stream.width || !stream.height) return null
    const rotation = rotationOf(stream)
    const swap = rotation === 90 || rotation === 270
    return {
      codec: stream.codec_name,
      width: swap ? stream.height : stream.width,
      height: swap ? stream.width : stream.height,
      rotation,
    }
  }

  function describeAudio(data) {
    const stream = data.streams.find((s) => s.codec_type === 'audio')
    if (!stream) return null
    const duration = Number(data.format?.duration ?? stream.duration)
    return {
      codec: stream.codec_name,
      duration: Number.isFinite(duration) ? duration : 0,
      sampleRate: Number(stream.sample_rate) || 0,
      channels: Number(stream.channels) || 0,
      bitRate: Number(data.format?.bit_rate) || 0,
    }
  }

  /** Writes a JPEG thumbnail whose long edge is at most `edge` pixels. FFmpeg applies rotation automatically. */
  async function thumbnail(input, output, edge = 360) {
    await requireTools()
    const { code, stderr } = await queue(() =>
      runTool(
        ffmpegPath,
        ['-v', 'error', '-y', '-i', input, '-frames:v', '1', '-vf', `scale=w=${edge}:h=${edge}:force_original_aspect_ratio=decrease`, '-q:v', '4', '-update', '1', output],
        { timeoutMs: 60_000 },
      ),
    )
    if (code !== 0) throw new ToolError('THUMBNAIL_FAILED', 'FFmpeg could not decode the image.', stderr)
  }

  /**
   * Decodes audio to mono 32-bit float samples at `sampleRate`, at most `maxSeconds` long.
   * Returns { samples: Float32Array, truncated }.
   */
  async function decodePcm(input, { sampleRate, maxSeconds }) {
    await requireTools()
    const maxBytes = Math.ceil(maxSeconds * sampleRate) * 4
    return queue(
      () =>
        new Promise((resolve, reject) => {
          const args = ['-v', 'error', '-i', input, '-t', String(maxSeconds), '-ac', '1', '-ar', String(sampleRate), '-f', 'f32le', '-acodec', 'pcm_f32le', 'pipe:1']
          const child = spawn(ffmpegPath, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
          const chunks = []
          let bytes = 0
          let stderr = ''
          const timer = setTimeout(() => {
            child.kill()
            reject(new ToolError('TIMEOUT', 'Decoding the music took too long.'))
          }, 120_000)
          child.stdout.on('data', (chunk) => {
            bytes += chunk.length
            if (bytes <= maxBytes + 4) chunks.push(chunk)
          })
          child.stderr.on('data', (chunk) => {
            if (stderr.length < 4000) stderr += chunk.toString('utf8')
          })
          child.on('error', (error) => {
            clearTimeout(timer)
            reject(new ToolError(error.code === 'ENOENT' ? 'NOT_FOUND' : 'SPAWN_FAILED', error.message))
          })
          child.on('close', (code) => {
            clearTimeout(timer)
            if (code !== 0) {
              reject(new ToolError('DECODE_FAILED', 'FFmpeg could not decode the music.', stderr))
              return
            }
            const buffer = Buffer.concat(chunks)
            const usable = buffer.length - (buffer.length % 4)
            // Copy into an aligned buffer so it can be transferred to a worker thread.
            const samples = new Float32Array(usable / 4)
            new Uint8Array(samples.buffer).set(buffer.subarray(0, usable))
            resolve({ samples, truncated: samples.length >= Math.floor(maxSeconds * sampleRate) - sampleRate })
          })
        }),
    )
  }

  return { ffmpegPath, getStatus, refreshStatus, requireTools, hasFilter, probe, describeImage, describeAudio, thumbnail, decodePcm }
}
