// FFmpeg filter graphs for rendering an editing plan. Pure functions: no I/O, no
// child processes. The server writes these graphs to files and runs FFmpeg with
// argument arrays (never a shell).
//
// Rendering happens in two kinds of passes:
//   1. Chunk passes: up to CHUNK_SIZE consecutive clips per pass. Each photo is decoded
//      once, scaled to cover the frame (with oversampling for smooth motion), animated with
//      zoompan, and joined to its neighbours with xfade (or concat for cuts).
//   2. Final pass: the chunk videos are joined with the plan's transitions at the chunk
//      boundaries, then colour, letterbox, titles, video fades and music are applied.
// Because a plan never has more than two clips on screen at once, joining chunks at a
// boundary transition gives exactly the same frames as rendering everything in one graph,
// while memory stays bounded however long the video is.

import { DEFAULT_ADJUSTMENTS, LOOKS } from '../plan.js'
import { hashString } from '../project.js'

export const CHUNK_SIZE = 8
export const FONT_FILE_NAME = 'font.ttf'

/** xfade transition names for plan transition types. */
export const XFADE_TRANSITIONS = {
  crossfade: 'fade',
  'fade-black': 'fadeblack',
  'zoom-in': 'zoomin',
  'slide-left': 'slideleft',
  'slide-right': 'slideright',
  'slide-up': 'slideup',
  'slide-down': 'slidedown',
  blur: 'hblur',
  'wipe-left': 'wipeleft',
  'wipe-right': 'wiperight',
  'circle-open': 'circleopen',
  'fade-white': 'fadewhite',
}

/** FFmpeg colour filters for each look (applied to the whole video, after brightness/contrast/saturation). */
export const LOOK_FILTERS = {
  none: [],
  warm: ['colorbalance=rs=0.1:gs=0.02:bs=-0.12:rm=0.09:gm=0.02:bm=-0.1:rh=0.05:bh=-0.06:pl=1'],
  cool: ['colorbalance=rs=-0.09:gs=0.01:bs=0.12:rm=-0.08:gm=0.02:bm=0.1:rh=-0.04:bh=0.06:pl=1'],
  vintage: ['eq=saturation=0.85', 'curves=preset=vintage'],
  noir: ['hue=s=0', 'curves=preset=increase_contrast'],
  'teal-orange': ['eq=contrast=1.08', 'colorbalance=rs=-0.15:gs=0.03:bs=0.15:rm=0.06:gm=0:bm=-0.06:rh=0.14:gh=0.04:bh=-0.14:pl=1'],
}

const r3 = (x) => Math.round(x * 1000) / 1000
const num = (x) => String(r3(x))

/**
 * Converts the plan's clip times to whole frames. Each clip gets startFrame/endFrame
 * (end exclusive) and `overlap`, the number of frames shared with the previous clip
 * (the transition). The last clip always ends exactly on the last frame of the video.
 */
export function frameTimeline(plan) {
  const fps = plan.output.fps
  const total = Math.round(plan.output.duration * fps)
  const clips = plan.clips.map((clip, index) => ({
    index,
    clip,
    startFrame: index === 0 ? 0 : Math.round(clip.start * fps),
    endFrame: index === plan.clips.length - 1 ? total : Math.round(clip.end * fps),
  }))
  clips.forEach((item, i) => {
    if (i === 0) {
      item.overlap = 0
      return
    }
    const previous = clips[i - 1]
    if (item.clip.transition.type === 'cut') item.startFrame = previous.endFrame
    item.overlap = Math.max(0, previous.endFrame - item.startFrame)
    if (item.overlap === 0) item.startFrame = previous.endFrame
  })
  clips.forEach((item) => {
    item.frames = item.endFrame - item.startFrame
    if (item.frames < 2) throw new RangeError(`Clip ${item.index + 1} is too short to render.`)
  })
  return { fps, total, clips }
}

/** Splits the timeline into consecutive chunks of at most `size` clips. */
export function chunkTimeline(timeline, size = CHUNK_SIZE) {
  const chunks = []
  for (let from = 0; from < timeline.clips.length; from += size) {
    const items = timeline.clips.slice(from, from + size)
    chunks.push({
      index: chunks.length,
      items,
      startFrame: items[0].startFrame,
      endFrame: items[items.length - 1].endFrame,
      frames: items[items.length - 1].endFrame - items[0].startFrame,
      // Transition from the previous chunk = the transition into this chunk's first clip.
      overlap: items[0].overlap,
      transition: items[0].clip.transition,
    })
  }
  return chunks
}

/** Oversampling factor: zoompan works on a larger image so slow motion stays smooth. */
export function oversampleFor(height, width) {
  return Math.min(width, height) >= 1000 ? 1.5 : 2
}

const even = (x) => Math.max(2, Math.round(x / 2) * 2)

/**
 * zoompan expressions for a clip's motion. `on` is the output frame number within the clip.
 * Intensity (0–1) scales how far the camera zooms or travels.
 */
export function motionExpressions(motion, frames, variant = 0) {
  const I = Math.max(0, Math.min(1, motion?.intensity ?? 0))
  const p = frames > 1 ? `(on/${frames - 1})` : '0'
  const zr = r3(0.04 + 0.16 * I) // zoom range
  const zp = r3(1.06 + 0.14 * I) // fixed zoom that leaves room to pan
  const centre = { x: '(iw-iw/zoom)/2', y: '(ih-ih/zoom)/2' }
  const pan = (from, to) => {
    const delta = r3(to - from)
    return delta >= 0 ? `(${from}+${delta}*${p})` : `(${from}-${-delta}*${p})`
  }
  switch (motion?.type) {
    case 'zoom-in':
      return { z: `1+${zr}*${p}`, ...centre }
    case 'zoom-out':
      return { z: `${r3(1 + zr)}-${zr}*${p}`, ...centre }
    case 'ken-burns': {
      const flip = variant % 2 === 1
      return {
        z: `1.02+${zr}*${p}`,
        x: `(iw-iw/zoom)*${pan(flip ? 0.65 : 0.35, flip ? 0.35 : 0.65)}`,
        y: `(ih-ih/zoom)*${pan(variant % 4 < 2 ? 0.4 : 0.6, variant % 4 < 2 ? 0.6 : 0.4)}`,
      }
    }
    case 'pan-left':
      return { z: `${zp}`, x: `(iw-iw/zoom)*${pan(0.9, 0.1)}`, y: centre.y }
    case 'pan-right':
      return { z: `${zp}`, x: `(iw-iw/zoom)*${pan(0.1, 0.9)}`, y: centre.y }
    case 'pan-up':
      return { z: `${zp}`, x: centre.x, y: `(ih-ih/zoom)*${pan(0.9, 0.1)}` }
    case 'pan-down':
      return { z: `${zp}`, x: centre.x, y: `(ih-ih/zoom)*${pan(0.1, 0.9)}` }
    default:
      return { z: '1', x: '0', y: '0' }
  }
}

function isDefaultAdjustments(adjustments) {
  if (!adjustments) return true
  return ['brightness', 'contrast', 'saturation'].every((key) => adjustments[key] == null || adjustments[key] === DEFAULT_ADJUSTMENTS[key])
}

/**
 * Look, vignette and film grain for the whole video. Strengths are 0–1 and are mapped to
 * fixed, bounded FFmpeg parameters, so a plan can never pass arbitrary values to a filter.
 */
export function effectFilters(video) {
  const filters = []
  const look = LOOKS.some((l) => l.id === video?.look) ? video.look : 'none'
  // Colour filters work in RGB; return to YUV explicitly so later filters keep the colour
  // (and film grain on plane 0 is luma, not the green channel).
  if (LOOK_FILTERS[look].length) filters.push(...LOOK_FILTERS[look], 'format=yuv420p')
  const vignette = clampUnit(video?.vignette)
  if (vignette > 0) filters.push(`vignette=angle=${num(0.25 + 0.55 * vignette)}`)
  const grain = clampUnit(video?.grain)
  if (grain > 0) filters.push(`noise=c0s=${Math.round(4 + 14 * grain)}:c0f=t`)
  return filters
}

function clampUnit(value) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0
}

function eqFilter(adjustments) {
  const a = { ...DEFAULT_ADJUSTMENTS, ...adjustments }
  return `eq=brightness=${num(a.brightness)}:contrast=${num(a.contrast)}:saturation=${num(a.saturation)}`
}

/** One clip: cover-scale the photo, animate it, and normalise format and timebase. */
export function clipFilter(inputLabel, item, output, outputLabel) {
  const { width: W, height: H, fps } = output
  const os = oversampleFor(H, W)
  const W2 = even(W * os)
  const H2 = even(H * os)
  const m = motionExpressions(item.clip.motion, item.frames, item.index)
  const parts = [
    `scale=${W2}:${H2}:force_original_aspect_ratio=increase:flags=lanczos`,
    `crop=${W2}:${H2}`,
    'setsar=1',
    `zoompan=z='${m.z}':x='${m.x}':y='${m.y}':d=${item.frames}:s=${W}x${H}:fps=${fps}`,
    'format=yuv420p',
    'setsar=1',
  ]
  if (!isDefaultAdjustments(item.clip.adjustments)) parts.push(eqFilter(item.clip.adjustments))
  parts.push(`settb=1/${fps}`)
  return `[${inputLabel}]${parts.join(',')}[${outputLabel}]`
}

/**
 * Joins labelled segments in order: xfade where segments overlap, concat for cuts.
 * segments: [{ label, frames, overlap, transition }]. Returns { lines, label, frames }.
 */
export function joinSegments(segments, fps, prefix) {
  const lines = []
  let label = segments[0].label
  let frames = segments[0].frames
  segments.slice(1).forEach((segment, k) => {
    const out = `${prefix}${k + 1}`
    if (segment.overlap > 0) {
      const transition = XFADE_TRANSITIONS[segment.transition.type] ?? 'fade'
      lines.push(`[${label}][${segment.label}]xfade=transition=${transition}:duration=${num(segment.overlap / fps)}:offset=${num((frames - segment.overlap) / fps)},settb=1/${fps}[${out}]`)
      frames += segment.frames - segment.overlap
    } else {
      lines.push(`[${label}][${segment.label}]concat=n=2:v=1:a=0,settb=1/${fps}[${out}]`)
      frames += segment.frames
    }
    label = out
  })
  return { lines, label, frames }
}

/** Filter graph for one chunk. Inputs 0..n-1 are the chunk's photos in clip order. */
export function chunkGraph(timeline, chunk, output) {
  const lines = chunk.items.map((item, k) => clipFilter(`${k}:v`, item, output, `c${k}`))
  const segments = chunk.items.map((item, k) => ({ label: `c${k}`, frames: item.frames, overlap: k === 0 ? 0 : item.overlap, transition: item.clip.transition }))
  const joined = joinSegments(segments, timeline.fps, 'j')
  if (joined.frames !== chunk.frames) throw new RangeError(`Chunk ${chunk.index + 1} has ${joined.frames} frames, expected ${chunk.frames}.`)
  lines.push(...joined.lines)
  lines.push(`[${joined.label}]null[v]`)
  return lines.join(';\n')
}

/** Height of each letterbox bar: 2.39:1 inside a landscape frame, 8% bars for tall frames. */
export function letterboxBar(width, height) {
  if (width / height > 1.2) return even(Math.max(0, (height - width / 2.39) / 2))
  return even(height * 0.08)
}

const FONT_SIZE = { small: 0.035, medium: 0.05, large: 0.07 }
const TEXT_FADE = 0.4

/** drawtext for one overlay. Text comes from a file in the job folder (no escaping needed). */
export function textFilter(overlay, textFile, output) {
  const size = Math.round(Math.min(output.width, output.height) * (FONT_SIZE[overlay.size] ?? 0.05) * 1.6)
  const y = overlay.position === 'top' ? 'h*0.12' : overlay.position === 'bottom' ? 'h*0.82-text_h' : '(h-text_h)/2'
  const s = num(overlay.start)
  const e = num(overlay.end)
  const fade = Math.min(TEXT_FADE, (overlay.end - overlay.start) / 3)
  const f = num(fade)
  const alpha = `if(lt(t,${s}),0,if(lt(t,${s}+${f}),(t-${s})/${f},if(lt(t,${e}-${f}),1,if(lt(t,${e}),(${e}-t)/${f},0))))`
  return [
    // expansion=none: titles are shown literally ("100%" must not be read as a %{…} sequence).
    `drawtext=fontfile=${FONT_FILE_NAME}:textfile=${textFile}:expansion=none`,
    `fontsize=${size}:fontcolor=white:shadowcolor=black@0.55:shadowx=${Math.max(2, Math.round(size / 30))}:shadowy=${Math.max(2, Math.round(size / 30))}`,
    `x=(w-text_w)/2:y=${y}`,
    `alpha='${alpha}':enable='between(t,${s},${e})'`,
  ].join(':')
}

/**
 * Final pass graph. Inputs 0..n-1 are chunk videos; input n is the music (when present).
 * `textFiles[i]` is the file name holding overlay i's text, or null to skip it (no font).
 */
export function finalGraph(plan, timeline, chunks, { textFiles = [], hasMusic = false } = {}) {
  const { width, height } = plan.output
  const fps = timeline.fps
  const D = timeline.total / fps
  const segments = chunks.map((chunk, i) => ({ label: `${i}:v`, frames: chunk.frames, overlap: i === 0 ? 0 : chunk.overlap, transition: chunk.transition }))
  const joined = joinSegments(segments, fps, 'k')
  if (joined.frames !== timeline.total) throw new RangeError(`Joined video has ${joined.frames} frames, expected ${timeline.total}.`)
  const lines = [...joined.lines]

  const post = []
  if (!isDefaultAdjustments(plan.video.adjustments)) post.push(eqFilter(plan.video.adjustments))
  post.push(...effectFilters(plan.video))
  if (plan.video.letterbox) {
    const bar = letterboxBar(width, height)
    if (bar > 0) post.push(`drawbox=x=0:y=0:w=iw:h=${bar}:color=black:t=fill`, `drawbox=x=0:y=ih-${bar}:w=iw:h=${bar}:color=black:t=fill`)
  }
  plan.overlays.forEach((overlay, i) => {
    if (textFiles[i]) post.push(textFilter(overlay, textFiles[i], plan.output))
  })
  if (plan.video.fadeIn > 0) post.push(`fade=t=in:st=0:d=${num(plan.video.fadeIn)}`)
  if (plan.video.fadeOut > 0) post.push(`fade=t=out:st=${num(D - plan.video.fadeOut)}:d=${num(plan.video.fadeOut)}`)
  post.push('format=yuv420p')
  lines.push(`[${joined.label}]${post.join(',')}[v]`)

  if (hasMusic) {
    const a = plan.audio
    const audio = [`atrim=start=${num(a.startOffset)}:end=${num(a.startOffset + D)}`, 'asetpts=PTS-STARTPTS']
    if (a.fadeIn > 0) audio.push(`afade=t=in:st=0:d=${num(a.fadeIn)}`)
    if (a.fadeOut > 0) audio.push(`afade=t=out:st=${num(D - a.fadeOut)}:d=${num(a.fadeOut)}`)
    if (a.volume !== 1) audio.push(`volume=${num(a.volume)}`)
    audio.push('aformat=sample_rates=48000:channel_layouts=stereo')
    lines.push(`[${chunks.length}:a]${audio.join(',')}[a]`)
  }
  return lines.join(';\n')
}

/** Encoder settings. Intermediates are near-lossless; the final file is a normal H.264/AAC MP4. */
export const ENCODE = {
  chunk: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p', '-threads', '4', '-x264-params', 'rc-lookahead=10'],
  final: ['-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-threads', '4', '-x264-params', 'rc-lookahead=20', '-movflags', '+faststart'],
  audio: ['-c:a', 'aac', '-b:a', '192k'],
}

/** Draft settings for previews: same graphs, smaller frame, much faster encoding. */
export const PREVIEW_ENCODE = {
  chunk: ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p', '-threads', '4'],
  final: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-pix_fmt', 'yuv420p', '-threads', '4', '-movflags', '+faststart'],
  audio: ['-c:a', 'aac', '-b:a', '128k'],
}

export const PREVIEW_SHORT_EDGE = 360

/** The plan with its frame scaled down for a preview render (duration and timing unchanged). */
export function previewPlan(plan, shortEdge = PREVIEW_SHORT_EDGE) {
  const { width, height } = plan.output
  const scale = Math.min(1, shortEdge / Math.min(width, height))
  return { ...plan, output: { ...plan.output, width: even(width * scale), height: even(height * scale) } }
}

/**
 * Identifies the rendered content of a plan: clips, look, audio, titles, frame, and the
 * exact media files used. Unchanged plans reuse their preview; any real change makes a new one.
 */
export function previewKey(plan, project) {
  const used = new Set(plan.clips.map((c) => c.photoId))
  const media = project.photos.filter((p) => used.has(p.id)).map((p) => [p.id, p.hash ?? p.size])
  const music = plan.audio.musicId && project.music ? [project.music.id, project.music.hash ?? project.music.size] : null
  return hashString(JSON.stringify({ clips: plan.clips, video: plan.video, audio: plan.audio, overlays: plan.overlays, output: plan.output, media, music }))
}

/** Arguments for a chunk pass (run with cwd = the job folder). */
export function chunkArgs(photoPaths, graphFile, outputFile, fps, encode = ENCODE) {
  return [
    '-hide_banner', '-v', 'error', '-nostats', '-progress', 'pipe:1', '-y',
    ...photoPaths.flatMap((p) => ['-i', p]),
    '-/filter_complex', graphFile,
    '-map', '[v]', '-r', String(fps), ...encode.chunk, '-an', outputFile,
  ]
}

/** Arguments for the final pass (run with cwd = the job folder). */
export function finalArgs(chunkFiles, musicPath, graphFile, outputFile, { fps, duration }, encode = ENCODE) {
  return [
    '-hide_banner', '-v', 'error', '-nostats', '-progress', 'pipe:1', '-y',
    ...chunkFiles.flatMap((p) => ['-i', p]),
    ...(musicPath ? ['-i', musicPath] : []),
    '-/filter_complex', graphFile,
    '-map', '[v]', ...(musicPath ? ['-map', '[a]'] : ['-an']),
    '-r', String(fps), '-t', num(duration), ...encode.final, ...(musicPath ? encode.audio : []), outputFile,
  ]
}

/** Reads the latest `frame=` value from FFmpeg `-progress` output. */
export function parseProgressFrame(text) {
  const matches = [...String(text).matchAll(/^frame=(\d+)/gm)]
  return matches.length ? Number(matches[matches.length - 1][1]) : null
}
