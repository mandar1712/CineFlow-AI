// CineFlow device speed test: renders a real 15-second editing plan (8 photos, motion,
// transitions, look, vignette, grain, title, music) with the in-browser renderer and reports
// how long it takes on this device. Uses synthetic media only.

import { createProject, normalizeProject } from '../../shared/project.js'
import { validatePlan } from '../../shared/plan.js'
import { generatePlan } from '../../shared/director/planner.js'
import { previewPlan } from '../../shared/render/graph.js'
import { WASM_ENCODE, WASM_PREVIEW_ENCODE, loadFFmpeg, onFFmpegLog, renderPlan } from '../web/render/wasmRender.js'
import { makeTestMusic, makeTestPhotos } from './synth.js'

const REQUIRED_FILTERS = ['zoompan', 'xfade', 'scale', 'crop', 'setsar', 'format', 'settb', 'concat', 'null', 'eq', 'colorbalance', 'curves', 'hue', 'vignette', 'noise', 'drawbox', 'drawtext', 'fade', 'atrim', 'asetpts', 'afade', 'volume', 'aformat']
const REQUIRED_ENCODERS = ['libx264', 'aac']
const INSTRUCTIONS = 'Start slowly with warm golden tones, a soft vignette and light film grain, then a beat drop with flashes to white. Add the title "Speed test" at the start.'

const $ = (selector) => document.querySelector(selector)
const results = { page: 'CineFlow speed test v1', startedAt: new Date().toISOString(), device: {}, ffmpeg: {}, tests: [] }

function log(line) {
  const el = $('#log')
  el.textContent += `${line}\n`
  el.scrollTop = el.scrollHeight
}

function setStatus(text, progress = null) {
  $('#status').textContent = text
  $('#bar').style.width = progress == null ? '0%' : `${Math.round(progress * 100)}%`
}

async function deviceInfo() {
  const estimate = await navigator.storage?.estimate?.().catch(() => null)
  results.device = {
    userAgent: navigator.userAgent,
    cpuThreads: navigator.hardwareConcurrency ?? null,
    memoryGB: navigator.deviceMemory ?? null,
    screen: `${screen.width}×${screen.height} @${devicePixelRatio}x`,
    secureContext: window.isSecureContext,
    storageQuotaMB: estimate?.quota ? Math.round(estimate.quota / 1024 / 1024) : null,
    webAssembly: typeof WebAssembly === 'object',
    offscreenCanvas: typeof OffscreenCanvas !== 'undefined',
  }
  $('#device').textContent = Object.entries(results.device).map(([k, v]) => `${k}: ${v}`).join('\n')
}

async function capture(ffmpeg, args) {
  const lines = []
  const off = onFFmpegLog(({ message }) => lines.push(message))
  try {
    await ffmpeg.exec(args)
  } finally {
    off()
  }
  return lines.join('\n')
}

function testProject(photos, resolution) {
  const base = createProject({ id: 'speed-test', now: Date.now(), name: 'Speed test' })
  return normalizeProject({
    ...base,
    output: { ...base.output, durationPreset: 15, aspectRatio: '9:16', resolution },
    director: { ...base.director, style: 'cinematic', speed: 'medium', transitions: 'dynamic', instructions: INSTRUCTIONS },
    photos: photos.map((p, i) => ({ id: `photo-${i}`, name: `test-${i + 1}.jpg`, size: p.blob.size, width: p.width, height: p.height })),
    music: { id: 'music-1', name: 'test.wav', size: 1, duration: 20 },
  })
}

async function runTest(label, plan, encode, media) {
  const validation = validatePlan(plan)
  if (!validation.valid) throw new Error(`Invalid test plan: ${validation.errors[0].message}`)
  log(`— ${label}: ${plan.output.width}×${plan.output.height}, ${plan.output.duration}s, ${plan.clips.length} clips`)
  const started = performance.now()
  const entry = { label, width: plan.output.width, height: plan.output.height, videoSeconds: plan.output.duration, clips: plan.clips.length }
  try {
    const out = await renderPlan(plan, media, {
      encode,
      onProgress: ({ progress, stage }) => setStatus(`${label}: ${stage}`, progress),
    })
    const seconds = (performance.now() - started) / 1000
    Object.assign(entry, { ok: true, seconds: Math.round(seconds * 10) / 10, secondsPerVideoSecond: Math.round((seconds / plan.output.duration) * 100) / 100, sizeKB: Math.round(out.data.length / 1024), duration: out.duration, timings: out.timings.map((t) => `${t.stage}: ${t.seconds.toFixed(1)}s`), warnings: out.warnings })
    log(`  done in ${seconds.toFixed(1)}s (${entry.secondsPerVideoSecond}s per second of video), ${entry.sizeKB} KB`)
    out.timings.forEach((t) => log(`    ${t.stage}: ${t.seconds.toFixed(1)}s`))
    const url = URL.createObjectURL(new Blob([out.data], { type: 'video/mp4' }))
    const figure = document.createElement('figure')
    figure.innerHTML = `<video controls playsinline src="${url}"></video><figcaption>${label} · ${seconds.toFixed(1)}s</figcaption>`
    $('#videos').append(figure)
  } catch (error) {
    Object.assign(entry, { ok: false, seconds: Math.round(((performance.now() - started) / 1000) * 10) / 10, error: String(error?.message ?? error) })
    log(`  FAILED after ${entry.seconds}s: ${entry.error}`)
  }
  results.tests.push(entry)
  return entry
}

async function start() {
  $('#run').disabled = true
  $('#copy').disabled = true
  $('#videos').innerHTML = ''
  results.tests = []
  let wakeLock = null
  try {
    wakeLock = await navigator.wakeLock?.request('screen').catch(() => null)
    setStatus('Loading the video engine (about 32 MB the first time)…')
    const { ffmpeg, loadSeconds } = await loadFFmpeg()
    results.ffmpeg.loadSeconds = Math.round(loadSeconds * 10) / 10
    log(`Video engine loaded in ${loadSeconds.toFixed(1)}s`)

    const version = await capture(ffmpeg, ['-hide_banner', '-version'])
    results.ffmpeg.version = version.split('\n')[0]
    const filters = await capture(ffmpeg, ['-hide_banner', '-filters'])
    const encoders = await capture(ffmpeg, ['-hide_banner', '-encoders'])
    const has = (text, name) => new RegExp(`\\s${name}\\s`).test(text)
    results.ffmpeg.missingFilters = REQUIRED_FILTERS.filter((f) => !has(filters, f))
    results.ffmpeg.missingEncoders = REQUIRED_ENCODERS.filter((e) => !has(encoders, e))
    log(`${results.ffmpeg.version}`)
    log(`Missing filters: ${results.ffmpeg.missingFilters.join(', ') || 'none'} · missing encoders: ${results.ffmpeg.missingEncoders.join(', ') || 'none'}`)

    setStatus('Making test photos and music…')
    const photos = await makeTestPhotos(8)
    const music = makeTestMusic(20)
    const font = new Uint8Array(await (await fetch('/fonts/Inter-Bold.ttf')).arrayBuffer())
    const media = {
      photo: async (id) => photos[Number(id.split('-')[1])].blob,
      music: async () => music,
      font: async () => font,
    }

    const plan720 = generatePlan(testProject(photos, '720p'))
    await runTest('Preview (360p)', previewPlan(plan720), WASM_PREVIEW_ENCODE, media)
    await runTest('Export 720p', plan720, WASM_ENCODE, media)
    if ($('#hd').checked) await runTest('Export 1080p', generatePlan(testProject(photos, '1080p')), WASM_ENCODE, media)
    setStatus('Finished. Tap “Copy results” and send them.', 1)
  } catch (error) {
    results.error = String(error?.message ?? error)
    log(`ERROR: ${results.error}`)
    setStatus('The test stopped with an error. Tap “Copy results” and send them.')
  } finally {
    await wakeLock?.release?.().catch(() => {})
    results.finishedAt = new Date().toISOString()
    $('#run').disabled = false
    $('#copy').disabled = false
    window.__speedTestResults = results
  }
}

async function copyResults() {
  const text = JSON.stringify(results, null, 2)
  try {
    await navigator.clipboard.writeText(text)
    $('#copy').textContent = 'Copied ✓'
  } catch {
    $('#log').textContent = text
    $('#copy').textContent = 'Select the text above and copy it'
  }
}

$('#run').addEventListener('click', start)
$('#copy').addEventListener('click', copyResults)
deviceInfo()
