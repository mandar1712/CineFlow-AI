// Rendering integration tests: real FFmpeg, synthetic media, temporary data folder.
// Frames of the output are sampled to prove that transitions, fades and letterbox are
// actually rendered, not just described in the plan.

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, unlink } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { createApp } from '../../server/app.js'
import { createRenderService } from '../../server/render/renderService.js'
import { createAudioAnalysisService } from '../../server/services/audioAnalysis.js'
import { createDirectorService } from '../../server/services/director.js'
import { createMediaTools, runTool } from '../../server/services/ffmpeg.js'
import { createMediaService } from '../../server/services/mediaService.js'
import { createProjectRepository } from '../../server/services/projectRepository.js'
import { PLAN_VERSION, planOutputFor } from '../../shared/plan.js'
import { createProject } from '../../shared/project.js'

let tmp, dataDir, mediaDir, server, base, tools, renders, repo, hasFfmpeg

const H = { 'x-cineflow-client': '1' }
async function api(method, url, json) {
  const init = { method, headers: { ...(method !== 'GET' ? H : {}) } }
  if (json !== undefined) {
    init.headers['content-type'] = 'application/json'
    init.body = JSON.stringify(json)
  }
  const res = await fetch(`${base}${url}`, init)
  const type = res.headers.get('content-type') ?? ''
  return { status: res.status, headers: res.headers, body: type.includes('json') ? await res.json() : res.status === 204 ? null : Buffer.from(await res.arrayBuffer()) }
}

async function upload(projectId, kind, name) {
  const res = await fetch(`${base}/api/projects/${projectId}/media?kind=${kind}&name=${name}`, {
    method: 'POST',
    headers: { ...H, 'content-type': 'application/octet-stream' },
    body: await readFile(path.join(mediaDir, name)),
  })
  return (await res.json()).item
}

async function newProject({ duration = 6, aspectRatio = '16:9', resolution = '720p' } = {}) {
  const draft = createProject({ id: randomUUID(), now: Date.now(), name: 'Render test: "colours"' })
  draft.output = { ...draft.output, durationPreset: 'custom', customDuration: duration, aspectRatio, resolution }
  return (await api('POST', '/api/projects', { project: draft })).body.project
}

/** Average RGB of a region of the frame at time t (seconds). */
async function sample(file, t, region = 'crop=iw/4:ih/4:iw*3/8:ih*3/8') {
  const { stdout } = await runTool('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `${region},scale=1:1:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { timeoutMs: 30_000, binary: true })
  const bytes = stdout
  return { r: bytes[0], g: bytes[1], b: bytes[2] }
}

async function waitForJob(jobId, until = (j) => !['queued', 'running'].includes(j.status), timeoutMs = 240_000) {
  const startedAt = Date.now()
  for (;;) {
    const { body } = await api('GET', `/api/renders/${jobId}`)
    if (until(body.job)) return body.job
    if (Date.now() - startedAt > timeoutMs) throw new Error(`job ${jobId} timed out in ${body.job.status}`)
    await new Promise((r) => setTimeout(r, 200))
  }
}

before(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'cineflow-render-'))
  dataDir = path.join(tmp, 'data')
  mediaDir = path.join(tmp, 'media')
  await mkdir(mediaDir, { recursive: true })
  const config = { dataDir, distDir: null, ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe' }
  tools = createMediaTools(config)
  const status = await tools.getStatus()
  hasFfmpeg = status.ffmpeg.available && status.ffprobe.available
  if (hasFfmpeg) {
    const ff = (args) => runTool('ffmpeg', ['-v', 'error', '-y', ...args], { timeoutMs: 60_000 })
    for (const [name, colour] of [['red.png', 'red'], ['blue.png', 'blue'], ['green.png', 'lime'], ['grey.png', '0x909090']]) {
      await ff(['-f', 'lavfi', '-i', `color=c=${colour}:s=640x480`, '-frames:v', '1', path.join(mediaDir, name)])
    }
    await ff(['-f', 'lavfi', '-i', 'testsrc2=size=800x600', '-frames:v', '1', path.join(mediaDir, 'pattern.jpg')])
    await ff(['-f', 'lavfi', '-i', 'sine=frequency=330:duration=40', '-c:a', 'libmp3lame', '-q:a', '6', path.join(mediaDir, 'music.mp3')])
  }
  repo = createProjectRepository(dataDir)
  await repo.init()
  renders = createRenderService({ repo, tools, log: { error() {} } })
  const app = createApp({
    config,
    repo,
    tools,
    media: createMediaService({ repo, tools }),
    director: createDirectorService({ repo }),
    analysis: createAudioAnalysisService({ repo, tools }),
    renders,
    log: { error() {} },
  })
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  base = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await renders?.idle()
  await new Promise((resolve) => server?.close(resolve))
  await rm(tmp, { recursive: true, force: true })
})

/** A hand-made plan: red, crossfade (1 s) to blue, hard cut to green with zoom. */
function colourPlan(project, ids, musicId) {
  return {
    version: PLAN_VERSION,
    generator: { type: 'manual', version: '1' },
    output: planOutputFor(project),
    sections: [{ id: 's1', type: 'custom', label: 'Main', start: 0, end: 6 }],
    clips: [
      { id: 'c1', photoId: ids.red, start: 0, end: 2.5, section: 's1', transition: { type: 'cut', duration: 0 }, motion: { type: 'none', intensity: 0 } },
      { id: 'c2', photoId: ids.blue, start: 1.5, end: 4.5, section: 's1', transition: { type: 'crossfade', duration: 1 }, motion: { type: 'none', intensity: 0 } },
      { id: 'c3', photoId: ids.green, start: 4.5, end: 6, section: 's1', transition: { type: 'cut', duration: 0 }, motion: { type: 'zoom-in', intensity: 0.5 } },
    ],
    video: { fadeIn: 0.5, fadeOut: 0, letterbox: true },
    audio: { musicId, startOffset: 0, fadeIn: 0, fadeOut: 0.5, volume: 1 },
    overlays: [{ id: 'o1', type: 'text', text: 'Test: it’s "on" — 100%', start: 3.5, end: 5.5, position: 'bottom', size: 'medium' }],
  }
}

describe('rendering', () => {
  it('renders a plan to an MP4 with real transitions, fades, letterbox, title and music', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    const project = await newProject()
    const ids = { red: (await upload(project.id, 'photo', 'red.png')).id, blue: (await upload(project.id, 'photo', 'blue.png')).id, green: (await upload(project.id, 'photo', 'green.png')).id }
    const music = await upload(project.id, 'music', 'music.mp3')
    const current = (await api('GET', `/api/projects/${project.id}`)).body.project
    const saved = await api('PUT', `/api/projects/${project.id}/plan`, { plan: colourPlan(current, ids, music.id) })
    assert.equal(saved.status, 200, JSON.stringify(saved.body))

    const started = await api('POST', `/api/projects/${project.id}/renders`)
    assert.equal(started.status, 202)
    const job = await waitForJob(started.body.job.id)
    assert.equal(job.status, 'done', JSON.stringify(job.error))
    assert.equal(job.progress, 1)
    // A low-memory warning is legitimate when the machine is busy (e.g. tests running in parallel);
    // anything else, such as a missing title font, would mean part of the plan was not rendered.
    assert.deepEqual(job.warnings.filter((w) => !w.includes('memory')), [])

    const file = job.path
    const probe = JSON.parse((await runTool('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,codec_name,width,height,nb_read_frames,r_frame_rate:format=duration', '-of', 'json', file])).stdout)
    const video = probe.streams.find((s) => s.codec_type === 'video')
    const audio = probe.streams.find((s) => s.codec_type === 'audio')
    assert.equal(video.codec_name, 'h264')
    assert.deepEqual([video.width, video.height], [1280, 720])
    assert.equal(video.r_frame_rate, '30/1')
    assert.equal(Number(video.nb_read_frames), 180, 'exactly duration × 30 frames')
    assert.equal(audio.codec_name, 'aac')
    assert.ok(Math.abs(Number(probe.format.duration) - 6) < 0.1)

    const start = await sample(file, 0.02)
    assert.ok(start.r + start.g + start.b < 120, `fade-in starts dark ${JSON.stringify(start)}`)
    const red = await sample(file, 1.0)
    assert.ok(red.r > 200 && red.b < 60, `red clip ${JSON.stringify(red)}`)
    const mix = await sample(file, 2.0)
    assert.ok(mix.r > 70 && mix.b > 70 && mix.r < 190 && mix.b < 190, `crossfade mixes red and blue ${JSON.stringify(mix)}`)
    const blue = await sample(file, 3.2)
    assert.ok(blue.b > 200 && blue.r < 60, `blue clip ${JSON.stringify(blue)}`)
    const green = await sample(file, 4.6)
    assert.ok(green.g > 200 && green.r < 60 && green.b < 60, `hard cut to green ${JSON.stringify(green)}`)
    const bar = await sample(file, 1.0, 'crop=iw:8:0:0')
    assert.ok(bar.r + bar.g + bar.b < 30, `letterbox bar is black ${JSON.stringify(bar)}`)

    // The export is recorded, streamable (range requests), downloadable and deletable.
    const after = (await api('GET', `/api/projects/${project.id}`)).body.project
    assert.equal(after.exports.length, 1)
    const record = after.exports[0]
    assert.equal(record.width, 1280)
    assert.match(record.name, /^Render test colours - \d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}\.mp4$/)
    const ranged = await fetch(`${base}/api/projects/${project.id}/exports/${record.id}/file`, { headers: { Range: 'bytes=0-1023' } })
    assert.equal(ranged.status, 206)
    const download = await fetch(`${base}/api/projects/${project.id}/exports/${record.id}/file?download=1`)
    assert.match(download.headers.get('content-disposition') ?? '', /attachment/)
    await download.arrayBuffer()
    const rendersDir = path.join(dataDir, 'projects', project.id, 'renders')
    assert.deepEqual((await readdir(rendersDir)).filter((n) => n.startsWith('.job-')), [], 'work folder removed')

    const removed = await api('DELETE', `/api/projects/${project.id}/exports/${record.id}`)
    assert.equal(removed.status, 200)
    assert.equal(removed.body.project.exports.length, 0)
    assert.deepEqual(await readdir(rendersDir), [])
  })

  it('renders the Phase 7 transitions (wipe, circle, flash) and effects (vignette, grain)', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    const project = await newProject()
    const ids = {
      red: (await upload(project.id, 'photo', 'red.png')).id,
      blue: (await upload(project.id, 'photo', 'blue.png')).id,
      green: (await upload(project.id, 'photo', 'green.png')).id,
      grey: (await upload(project.id, 'photo', 'grey.png')).id,
    }
    const current = (await api('GET', `/api/projects/${project.id}`)).body.project
    const still = { type: 'none', intensity: 0 }
    const plan = {
      version: PLAN_VERSION,
      generator: { type: 'manual', version: '1' },
      output: planOutputFor(current),
      sections: [{ id: 's1', type: 'custom', label: 'Main', start: 0, end: 6 }],
      clips: [
        { id: 'c1', photoId: ids.red, start: 0, end: 2, section: 's1', transition: { type: 'cut', duration: 0 }, motion: still },
        { id: 'c2', photoId: ids.blue, start: 1.5, end: 3.5, section: 's1', transition: { type: 'wipe-left', duration: 0.5 }, motion: still },
        { id: 'c3', photoId: ids.green, start: 3, end: 5, section: 's1', transition: { type: 'circle-open', duration: 0.5 }, motion: still },
        { id: 'c4', photoId: ids.grey, start: 4.5, end: 6, section: 's1', transition: { type: 'fade-white', duration: 0.5 }, motion: still },
      ],
      video: { fadeIn: 0, fadeOut: 0, letterbox: false, look: 'none', vignette: 1, grain: 0.8 },
      audio: { musicId: null, startOffset: 0, fadeIn: 0, fadeOut: 0, volume: 1 },
      overlays: [],
    }
    const saved = await api('PUT', `/api/projects/${project.id}/plan`, { plan })
    assert.equal(saved.status, 200, JSON.stringify(saved.body))
    const started = await api('POST', `/api/projects/${project.id}/renders`)
    const job = await waitForJob(started.body.job.id)
    assert.equal(job.status, 'done', JSON.stringify(job.error))
    const file = job.path
    const left = 'crop=iw/8:ih/8:iw/8:ih*7/16'
    const right = 'crop=iw/8:ih/8:iw*6/8:ih*7/16'
    const middle = 'crop=iw/16:ih/16:iw*15/32:ih*15/32'
    const corner = 'crop=iw/10:ih/10:0:0'

    // Wipe halfway: one side still red, the other already blue.
    const wipeL = await sample(file, 1.75, left)
    const wipeR = await sample(file, 1.75, right)
    const isRed = (c) => c.r > 150 && c.b < 60
    const isBlue = (c) => c.b > 150 && c.r < 60
    assert.ok((isRed(wipeL) && isBlue(wipeR)) || (isBlue(wipeL) && isRed(wipeR)), `wipe splits the frame ${JSON.stringify({ wipeL, wipeR })}`)
    // Circle reveal: green in the middle, blue still at the edge.
    const circleMid = await sample(file, 3.3, middle)
    const circleEdge = await sample(file, 3.1, 'crop=iw/10:ih/10:iw/40:ih*9/20')
    assert.ok(circleMid.g > 150 && circleMid.b < 80, `circle opens on the next photo ${JSON.stringify(circleMid)}`)
    assert.ok(circleEdge.b > circleEdge.g, `outside the circle is the previous photo ${JSON.stringify(circleEdge)}`)
    // Flash to white, halfway through the transition.
    const flash = await sample(file, 4.75, middle)
    assert.ok(flash.r > 200 && flash.g > 200 && flash.b > 200, `flash to white ${JSON.stringify(flash)}`)
    // Vignette on the grey photo: corners much darker than the centre, which stays grey.
    const centre = await sample(file, 5.6, middle)
    const dark = await sample(file, 5.6, corner)
    assert.ok(Math.abs(centre.r - 0x90) < 20 && Math.abs(centre.r - centre.b) < 10, `centre stays neutral grey ${JSON.stringify(centre)}`)
    assert.ok(dark.g < centre.g - 40, `vignette darkens the corners ${JSON.stringify({ centre, dark })}`)
    // Grain: a flat grey area is no longer flat, and changes between frames.
    const pixels = async (time) => (await runTool('ffmpeg', ['-v', 'error', '-ss', String(time), '-i', file, '-frames:v', '1', '-vf', 'crop=64:64:(iw-64)/2:(ih-64)/2', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], { timeoutMs: 30_000, binary: true })).stdout
    const a = await pixels(5.5)
    const b = await pixels(5.6)
    const mean = a.reduce((s, v) => s + v, 0) / a.length
    const sigma = Math.sqrt(a.reduce((s, v) => s + (v - mean) ** 2, 0) / a.length)
    assert.ok(sigma > 1.5, `film grain survives encoding (σ=${sigma.toFixed(2)})`)
    assert.ok(!a.equals(b), 'grain changes from frame to frame')
  })

  it('renders a low-resolution preview of the same plan, reuses it, and replaces it after edits', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    const project = await newProject()
    const ids = { red: (await upload(project.id, 'photo', 'red.png')).id, blue: (await upload(project.id, 'photo', 'blue.png')).id, green: (await upload(project.id, 'photo', 'green.png')).id }
    const music = await upload(project.id, 'music', 'music.mp3')
    const current = (await api('GET', `/api/projects/${project.id}`)).body.project
    const plan = colourPlan(current, ids, music.id)
    await api('PUT', `/api/projects/${project.id}/plan`, { plan })

    const none = await api('GET', `/api/projects/${project.id}/preview`)
    assert.deepEqual([none.body.preview, none.body.current], [null, false])

    const started = await api('POST', `/api/projects/${project.id}/preview`)
    assert.equal(started.status, 202)
    const job = await waitForJob(started.body.job.id)
    assert.equal(job.status, 'done', JSON.stringify(job.error))
    assert.equal(job.kind, 'preview')
    assert.deepEqual([job.preview.width, job.preview.height], [640, 360], 'scaled to a 360 px short edge')

    const state = (await api('GET', `/api/projects/${project.id}/preview`)).body
    assert.equal(state.current, true)
    const res = await fetch(`${base}/api/projects/${project.id}/preview/file`, { headers: { Range: 'bytes=0-99' } })
    assert.equal(res.status, 206)
    await res.arrayBuffer()

    // Same renderer, same effects: the crossfade is still a real mix in the preview.
    const file = path.join(dataDir, 'projects', project.id, 'renders', '.preview', state.preview.file)
    const mix = await sample(file, 2.0)
    assert.ok(mix.r > 70 && mix.b > 70, `preview crossfade ${JSON.stringify(mix)}`)
    const frames = JSON.parse((await runTool('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=nb_read_frames', '-of', 'json', file])).stdout)
    assert.equal(Number(frames.streams[0].nb_read_frames), 180, 'same timing as the full render')

    const reused = await api('POST', `/api/projects/${project.id}/preview`)
    assert.equal(reused.status, 200, 'an unchanged plan reuses its preview')
    assert.equal(reused.body.job, null)

    const edited = { ...plan, clips: plan.clips.map((c, i) => (i === 1 ? { ...c, transition: { type: 'slide-left', duration: 1 } } : c)) }
    await api('PUT', `/api/projects/${project.id}/plan`, { plan: edited })
    assert.equal((await api('GET', `/api/projects/${project.id}/preview`)).body.current, false, 'editing the plan makes the preview out of date')
    const again = await api('POST', `/api/projects/${project.id}/preview`)
    assert.equal(again.status, 202)
    const second = await waitForJob(again.body.job.id)
    assert.equal(second.status, 'done')
    const previewDir = path.join(dataDir, 'projects', project.id, 'renders', '.preview')
    assert.deepEqual((await readdir(previewDir)).sort(), [second.preview.file, 'preview.json'].sort(), 'only the latest preview is kept')
    assert.equal((await api('GET', `/api/projects/${project.id}`)).body.project.exports.length, 0, 'previews are not exports')
  })

  it('refuses to render without a plan or with missing media', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    const project = await newProject()
    const noPlan = await api('POST', `/api/projects/${project.id}/renders`)
    assert.equal(noPlan.status, 409)
    assert.equal(noPlan.body.error.code, 'NO_PLAN')

    const ids = { red: (await upload(project.id, 'photo', 'red.png')).id, blue: (await upload(project.id, 'photo', 'blue.png')).id, green: (await upload(project.id, 'photo', 'green.png')).id }
    const music = await upload(project.id, 'music', 'music.mp3')
    const current = (await api('GET', `/api/projects/${project.id}`)).body.project
    await api('PUT', `/api/projects/${project.id}/plan`, { plan: colourPlan(current, ids, music.id) })
    const photo = current.photos.find((p) => p.id === ids.blue)
    await unlink(path.join(dataDir, 'projects', project.id, 'media', photo.file))
    const missing = await api('POST', `/api/projects/${project.id}/renders`)
    assert.equal(missing.status, 409)
    assert.equal(missing.body.error.code, 'MEDIA_MISSING')
  })

  it('renders one job at a time, queues the next, and cancels safely', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    // A longer generated plan to cancel, and a short one queued behind it.
    const long = await newProject({ duration: 30, aspectRatio: '9:16', resolution: '1080p' })
    for (const name of ['red.png', 'blue.png', 'green.png', 'pattern.jpg']) await upload(long.id, 'photo', name)
    await upload(long.id, 'music', 'music.mp3')
    assert.equal((await api('POST', `/api/projects/${long.id}/plan/generate`, {})).status, 200)

    const short = await newProject()
    const ids = { red: (await upload(short.id, 'photo', 'red.png')).id, blue: (await upload(short.id, 'photo', 'blue.png')).id, green: (await upload(short.id, 'photo', 'green.png')).id }
    const music = await upload(short.id, 'music', 'music.mp3')
    const shortProject = (await api('GET', `/api/projects/${short.id}`)).body.project
    await api('PUT', `/api/projects/${short.id}/plan`, { plan: colourPlan(shortProject, ids, music.id) })

    const first = (await api('POST', `/api/projects/${long.id}/renders`)).body.job
    const again = (await api('POST', `/api/projects/${long.id}/renders`)).body.job
    assert.equal(again.id, first.id, 'a second request for the same project returns the running job')
    const second = (await api('POST', `/api/projects/${short.id}/renders`)).body.job
    assert.equal(second.status, 'queued')
    assert.equal(second.queuePosition, 1)

    await waitForJob(first.id, (j) => j.status === 'running' && j.progress > 0.02)
    const cancelled = (await api('DELETE', `/api/renders/${first.id}`)).body.job
    assert.ok(['running', 'cancelled'].includes(cancelled.status))
    const finalFirst = await waitForJob(first.id)
    assert.equal(finalFirst.status, 'cancelled')

    const finalSecond = await waitForJob(second.id)
    assert.equal(finalSecond.status, 'done', 'the queued job runs after the cancelled one')

    const longProject = (await api('GET', `/api/projects/${long.id}`)).body.project
    assert.equal(longProject.exports.length, 0, 'a cancelled render leaves no export')
    const leftovers = await readdir(path.join(dataDir, 'projects', long.id, 'renders')).catch(() => [])
    assert.deepEqual(leftovers, [], 'a cancelled render leaves no files')
    assert.equal((await api('GET', `/api/projects/${long.id}/renders/latest`)).body.job.id, first.id)
  })

  it('still renders, without titles and with a warning, when FFmpeg has no drawtext filter', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    const project = await newProject()
    const ids = { red: (await upload(project.id, 'photo', 'red.png')).id, blue: (await upload(project.id, 'photo', 'blue.png')).id, green: (await upload(project.id, 'photo', 'green.png')).id }
    const music = await upload(project.id, 'music', 'music.mp3')
    const current = (await api('GET', `/api/projects/${project.id}`)).body.project
    await api('PUT', `/api/projects/${project.id}/plan`, { plan: colourPlan(current, ids, music.id) })
    const limited = createRenderService({ repo, tools: { ...tools, hasFilter: async (name) => name !== 'drawtext' }, log: { error() {} } })
    const started = await limited.start(project.id)
    let job
    for (let i = 0; i < 600; i += 1) {
      job = limited.get(started.id)
      if (!['queued', 'running'].includes(job.status)) break
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    assert.equal(job.status, 'done', JSON.stringify(job.error))
    assert.ok(job.warnings.some((w) => w.includes('no drawtext filter')), JSON.stringify(job.warnings))
  })

  it('stopAll (used at shutdown) cancels the running and queued renders and waits for FFmpeg', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    const long = await newProject({ duration: 30, aspectRatio: '9:16', resolution: '1080p' })
    for (const name of ['red.png', 'blue.png', 'green.png', 'pattern.jpg']) await upload(long.id, 'photo', name)
    await upload(long.id, 'music', 'music.mp3')
    assert.equal((await api('POST', `/api/projects/${long.id}/plan/generate`, {})).status, 200)
    const other = await newProject()
    for (const name of ['red.png', 'blue.png', 'green.png']) await upload(other.id, 'photo', name)
    await upload(other.id, 'music', 'music.mp3')
    assert.equal((await api('POST', `/api/projects/${other.id}/plan/generate`, {})).status, 200)

    const running = (await api('POST', `/api/projects/${long.id}/renders`)).body.job
    const queued = (await api('POST', `/api/projects/${other.id}/renders`)).body.job
    await waitForJob(running.id, (j) => j.status === 'running' && j.progress > 0.02)
    const started = Date.now()
    await renders.stopAll()
    assert.ok(Date.now() - started < 5000, 'returns quickly')
    assert.equal(renders.get(running.id).status, 'cancelled')
    assert.equal(renders.get(queued.id).status, 'cancelled')
    await renders.idle()
  })
})
