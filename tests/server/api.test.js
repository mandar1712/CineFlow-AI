// Integration tests for the local backend. Uses a temporary data folder and
// synthetic media generated with FFmpeg (never real user files).

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { createProject } from '../../shared/project.js'
import { PLAN_VERSION, planOutputFor } from '../../shared/plan.js'
import { createApp } from '../../server/app.js'
import { createAudioAnalysisService } from '../../server/services/audioAnalysis.js'
import { createDirectorService } from '../../server/services/director.js'
import { createMediaTools, runTool } from '../../server/services/ffmpeg.js'
import { setClipHold } from '../../shared/director/index.js'
import { createMediaService } from '../../server/services/mediaService.js'
import { createProjectRepository } from '../../server/services/projectRepository.js'

let tmp, dataDir, mediaDir, server, base, tools, hasFfmpeg

async function makeMedia() {
  const ff = (args) => runTool('ffmpeg', ['-v', 'error', '-y', ...args], { timeoutMs: 60_000 })
  await ff(['-f', 'lavfi', '-i', 'testsrc2=size=640x480', '-frames:v', '1', path.join(mediaDir, 'wide.jpg')])
  await ff(['-f', 'lavfi', '-i', 'smptebars=size=480x640', '-frames:v', '1', path.join(mediaDir, 'tall.png')])
  await ff(['-f', 'lavfi', '-i', 'mandelbrot=size=320x240', '-frames:v', '1', path.join(mediaDir, 'fractal.webp')])
  await ff(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=20', '-c:a', 'libmp3lame', '-q:a', '6', path.join(mediaDir, 'song.mp3')])
  await ff(['-f', 'lavfi', '-i', 'sine=frequency=330:duration=8', path.join(mediaDir, 'short.wav')])
  await ff(['-f', 'lavfi', '-i', "aevalsrc=0.8*sin(2*PI*60*t)*exp(-25*mod(t\\,0.5)):s=44100:d=20", '-c:a', 'libmp3lame', '-q:a', '4', path.join(mediaDir, 'beat120.mp3')])
  await writeFile(path.join(mediaDir, 'fake.jpg'), 'this is not an image')
  // A landscape JPEG with EXIF Orientation = 6 (displayed rotated 90°, i.e. portrait), like phone photos.
  const base = await readFile(path.join(mediaDir, 'wide.jpg'))
  const tiff = Buffer.from([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0])
  const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff])
  const len = Buffer.alloc(2)
  len.writeUInt16BE(app1.length + 2)
  await writeFile(path.join(mediaDir, 'phone.jpg'), Buffer.concat([base.subarray(0, 2), Buffer.from([0xff, 0xe1]), len, app1, base.subarray(2)]))
  // Valid JPEG signature followed by garbage: passes the signature check, fails decoding.
  const jpeg = await readFile(path.join(mediaDir, 'wide.jpg'))
  await writeFile(path.join(mediaDir, 'truncated.jpg'), Buffer.concat([jpeg.subarray(0, 64), Buffer.alloc(2048, 7)]))
}

const HEADERS = { 'x-cineflow-client': '1' }

async function api(method, url, { json, raw, headers = {} } = {}) {
  const init = { method, headers: { ...headers } }
  if (json !== undefined) {
    init.headers['content-type'] = 'application/json'
    init.headers['x-cineflow-client'] ??= '1'
    init.body = JSON.stringify(json)
  } else if (raw !== undefined) {
    init.headers['content-type'] = 'application/octet-stream'
    init.headers['x-cineflow-client'] ??= '1'
    init.body = raw
  } else if (method !== 'GET') {
    Object.assign(init.headers, HEADERS, headers)
  }
  const res = await fetch(`${base}${url}`, init)
  const type = res.headers.get('content-type') ?? ''
  const body = type.includes('json') ? await res.json() : res.status === 204 ? null : Buffer.from(await res.arrayBuffer())
  return { status: res.status, body, headers: res.headers }
}

async function upload(projectId, kind, fileName, { as = fileName } = {}) {
  const raw = await readFile(path.join(mediaDir, fileName))
  return api('POST', `/api/projects/${projectId}/media?kind=${kind}&name=${encodeURIComponent(as)}`, { raw })
}

async function newProject(name = 'API test') {
  const project = createProject({ id: randomUUID(), now: Date.now(), name })
  const res = await api('POST', '/api/projects', { json: { project } })
  assert.equal(res.status, 201, JSON.stringify(res.body))
  return res.body.project
}

before(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'cineflow-test-'))
  dataDir = path.join(tmp, 'data')
  mediaDir = path.join(tmp, 'media')
  await import('node:fs/promises').then((fs) => fs.mkdir(mediaDir, { recursive: true }))
  const config = { dataDir, distDir: null, ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe' }
  tools = createMediaTools(config)
  const status = await tools.getStatus()
  hasFfmpeg = status.ffmpeg.available && status.ffprobe.available
  if (hasFfmpeg) await makeMedia()
  const repo = createProjectRepository(dataDir)
  await repo.init()
  const app = createApp({ config, repo, media: createMediaService({ repo, tools }), tools, director: createDirectorService({ repo }), analysis: createAudioAnalysisService({ repo, tools }), log: { error() {} } })
  server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  base = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await new Promise((resolve) => server?.close(resolve))
  await rm(tmp, { recursive: true, force: true })
})

describe('security', () => {
  it('reports health', async () => {
    const res = await api('GET', '/api/health')
    assert.equal(res.status, 200)
    assert.equal(res.body.ok, true)
    assert.equal(typeof res.body.ffmpeg.available, 'boolean')
  })

  it('rejects state-changing requests without the client header', async () => {
    const project = createProject({ id: randomUUID(), now: 1, name: 'x' })
    const res = await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ project }),
    })
    assert.equal(res.status, 403)
  })

  it('rejects requests addressed to a non-local host name (DNS rebinding)', async () => {
    const status = await new Promise((resolve, reject) => {
      const req = http.request(`${base}/api/health`, { headers: { Host: 'evil.example.com' } }, (res) => {
        res.resume()
        resolve(res.statusCode)
      })
      req.on('error', reject)
      req.end()
    })
    assert.equal(status, 403)
  })

  it('treats non-UUID and traversal ids as not found', async () => {
    assert.equal((await api('GET', '/api/projects/..%2F..%2Fwindows')).status, 404)
    assert.equal((await api('GET', '/api/projects/not-a-uuid')).status, 404)
  })

  it('rejects malformed JSON', async () => {
    const res = await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json', ...HEADERS }, body: '{bad' })
    assert.equal(res.status, 400)
  })
})

describe('projects', () => {
  it('creates, lists, reads, renames and deletes a project', async () => {
    const project = await newProject('Lifecycle')
    const list = await api('GET', '/api/projects')
    assert.ok(list.body.projects.some((p) => p.id === project.id))

    const renamed = await api('PUT', `/api/projects/${project.id}`, { json: { project: { ...project, name: 'Renamed' } } })
    assert.equal(renamed.status, 200)
    assert.equal(renamed.body.project.name, 'Renamed')
    const onDisk = JSON.parse(await readFile(path.join(dataDir, 'projects', project.id, 'project.json'), 'utf8'))
    assert.equal(onDisk.name, 'Renamed')

    assert.equal((await api('DELETE', `/api/projects/${project.id}`)).status, 204)
    assert.equal((await api('GET', `/api/projects/${project.id}`)).status, 404)
    const dirs = await readdir(path.join(dataDir, 'projects'))
    assert.ok(!dirs.includes(project.id))
  })

  it('validates create input', async () => {
    const valid = createProject({ id: randomUUID(), now: 1, name: 'ok' })
    assert.equal((await api('POST', '/api/projects', { json: { project: { ...valid, id: '../x' } } })).status, 400)
    assert.equal((await api('POST', '/api/projects', { json: { project: { ...valid, name: '  ' } } })).status, 400)
    assert.equal((await api('POST', '/api/projects', { json: { project: valid } })).status, 201)
    assert.equal((await api('POST', '/api/projects', { json: { project: valid } })).status, 409)
  })

  it('imports browser-stored projects with media marked missing and server fields stripped', async () => {
    const project = {
      ...createProject({ id: randomUUID(), now: 1, name: 'Imported' }),
      photos: [{ id: randomUUID(), name: 'wide.jpg', size: 10, width: 640, height: 480, file: '../../evil.jpg', hash: 'x' }],
    }
    const res = await api('POST', '/api/projects', { json: { project } })
    assert.equal(res.status, 201)
    const [photo] = res.body.project.photos
    assert.equal(photo.missing, true)
    assert.equal(photo.file, undefined)
    assert.equal(photo.hash, undefined)
  })
})

describe('media', { skip: false }, () => {
  it('imports JPG, PNG and WebP with FFprobe metadata and thumbnails', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    const project = await newProject('Media')
    const jpg = await upload(project.id, 'photo', 'wide.jpg')
    assert.equal(jpg.status, 201, JSON.stringify(jpg.body))
    assert.equal(jpg.body.item.width, 640)
    assert.equal(jpg.body.item.height, 480)
    assert.equal(jpg.body.item.format, 'JPEG')
    assert.equal(jpg.body.item.file, `${jpg.body.item.id}.jpg`)

    const png = await upload(project.id, 'photo', 'tall.png')
    assert.equal(png.status, 201)
    assert.deepEqual([png.body.item.width, png.body.item.height], [480, 640])
    const webp = await upload(project.id, 'photo', 'fractal.webp')
    assert.equal(webp.status, 201, JSON.stringify(webp.body))

    const phone = await upload(project.id, 'photo', 'phone.jpg')
    assert.equal(phone.status, 201, JSON.stringify(phone.body))
    assert.deepEqual([phone.body.item.width, phone.body.item.height], [480, 640], 'EXIF orientation applied to dimensions')

    const thumb = await api('GET', `/api/projects/${project.id}/media/${jpg.body.item.id}/thumb`)
    assert.equal(thumb.status, 200)
    assert.equal(thumb.headers.get('content-type'), 'image/jpeg')
    assert.equal(thumb.headers.get('x-content-type-options'), 'nosniff')
    const original = await api('GET', `/api/projects/${project.id}/media/${jpg.body.item.id}/file`)
    assert.equal(original.status, 200)
    assert.deepEqual(original.body, await readFile(path.join(mediaDir, 'wide.jpg')))

    const stored = await readdir(path.join(dataDir, 'projects', project.id, 'media'))
    assert.equal(stored.length, 4)
    assert.ok(stored.every((name) => /^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(name)), stored.join())
  })

  it('rejects duplicates, fake images, corrupt images and unsupported types', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    const project = await newProject('Rejections')
    assert.equal((await upload(project.id, 'photo', 'wide.jpg')).status, 201)

    const dup = await upload(project.id, 'photo', 'wide.jpg', { as: 'renamed-copy.jpg' })
    assert.equal(dup.status, 409)
    assert.equal(dup.body.error.code, 'DUPLICATE')

    const fake = await upload(project.id, 'photo', 'fake.jpg')
    assert.equal(fake.status, 415)
    assert.equal(fake.body.error.code, 'NOT_AN_IMAGE')

    const corrupt = await upload(project.id, 'photo', 'truncated.jpg')
    assert.equal(corrupt.status, 422)
    assert.equal(corrupt.body.error.code, 'DECODE_FAILED')

    const gif = await upload(project.id, 'photo', 'wide.jpg', { as: 'anim.gif' })
    assert.equal(gif.status, 415)

    const asMusic = await upload(project.id, 'music', 'wide.jpg', { as: 'song.mp3' })
    assert.equal(asMusic.status, 415)
    assert.equal(asMusic.body.error.code, 'NOT_AUDIO')

    const left = await readdir(path.join(dataDir, 'projects', project.id, 'media'))
    assert.equal(left.length, 1, 'rejected uploads leave no files behind')
    const tmpLeft = await readdir(path.join(dataDir, 'projects', project.id, 'tmp')).catch(() => [])
    assert.equal(tmpLeft.length, 0)
  })

  it('imports music, then replaces it and removes the old copy', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    const project = await newProject('Music')
    const mp3 = await upload(project.id, 'music', 'song.mp3')
    assert.equal(mp3.status, 201, JSON.stringify(mp3.body))
    assert.ok(Math.abs(mp3.body.item.duration - 20) < 0.2, String(mp3.body.item.duration))
    assert.equal(mp3.body.item.format, 'MP3')

    const wav = await upload(project.id, 'music', 'short.wav')
    assert.equal(wav.status, 201)
    assert.equal(wav.body.replaced, true)
    assert.ok(Math.abs(wav.body.item.duration - 8) < 0.1)
    const stored = await readdir(path.join(dataDir, 'projects', project.id, 'media'))
    assert.deepEqual(stored, [`${wav.body.item.id}.wav`])

    const audio = await api('GET', `/api/projects/${project.id}/media/${wav.body.item.id}/file`, { headers: { Range: 'bytes=0-99' } })
    assert.equal(audio.status, 206, 'supports range requests for seeking')
  })

  it('reorders photos via PUT but never lets the client add, alter or drop media', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    const project = await newProject('Order')
    const a = (await upload(project.id, 'photo', 'wide.jpg')).body.item
    const b = (await upload(project.id, 'photo', 'tall.png')).body.item
    const c = (await upload(project.id, 'photo', 'fractal.webp')).body.item

    const forged = { id: randomUUID(), name: 'evil.jpg', size: 1, file: '../../../evil.jpg' }
    const res = await api('PUT', `/api/projects/${project.id}`, {
      json: { project: { ...project, photos: [{ ...c, width: 1 }, forged, a] } }, // b omitted
    })
    assert.equal(res.status, 200)
    const ids = res.body.project.photos.map((p) => p.id)
    assert.deepEqual(ids, [c.id, a.id, b.id], 'client order first, unmentioned photos kept at the end')
    assert.equal(res.body.project.photos[0].width, c.width, 'server metadata wins')
  })

  it('deletes media files with the project record', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    const project = await newProject('Delete media')
    const photo = (await upload(project.id, 'photo', 'wide.jpg')).body.item
    const res = await api('DELETE', `/api/projects/${project.id}/media/${photo.id}`)
    assert.equal(res.status, 200)
    assert.equal(res.body.project.photos.length, 0)
    assert.deepEqual(await readdir(path.join(dataDir, 'projects', project.id, 'media')), [])
    assert.deepEqual(await readdir(path.join(dataDir, 'projects', project.id, 'thumbs')), [])
    assert.equal((await api('DELETE', `/api/projects/${project.id}/media/${photo.id}`)).status, 404)
  })

  it('detects files deleted outside the app and re-links them when re-added', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    const project = await newProject('Missing')
    const photo = (await upload(project.id, 'photo', 'wide.jpg')).body.item
    await unlink(path.join(dataDir, 'projects', project.id, 'media', photo.file))

    const reopened = await api('GET', `/api/projects/${project.id}`)
    assert.equal(reopened.body.project.photos[0].missing, true)
    assert.equal((await api('GET', `/api/projects/${project.id}/media/${photo.id}/file`)).status, 404)

    const relinked = await upload(project.id, 'photo', 'wide.jpg')
    assert.equal(relinked.status, 200)
    assert.equal(relinked.body.relinked, true)
    assert.equal(relinked.body.item.id, photo.id)
    assert.equal(relinked.body.project.photos[0].missing, undefined)
  })

  it('duplicates a project including its media', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    const project = await newProject('Original')
    await upload(project.id, 'photo', 'wide.jpg')
    await upload(project.id, 'music', 'song.mp3')
    const res = await api('POST', `/api/projects/${project.id}/duplicate`)
    assert.equal(res.status, 201)
    const copy = res.body.project
    assert.notEqual(copy.id, project.id)
    assert.equal(copy.name, 'Original (copy)')
    assert.equal(copy.photos.length, 1)
    assert.ok(!copy.photos[0].missing && !copy.music.missing)
    const thumb = await api('GET', `/api/projects/${copy.id}/media/${copy.photos[0].id}/thumb`)
    assert.equal(thumb.status, 200)
  })
})

describe('editing plans', () => {
  it('validates, saves and re-validates plans against the project', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    let project = await newProject('Plan')
    project = (await api('PUT', `/api/projects/${project.id}`, {
      json: { project: { ...project, output: { ...project.output, durationPreset: 'custom', customDuration: 6 } } },
    })).body.project
    const a = (await upload(project.id, 'photo', 'wide.jpg')).body.item
    const b = (await upload(project.id, 'photo', 'tall.png')).body.item
    const music = (await upload(project.id, 'music', 'song.mp3')).body.item

    const plan = {
      version: PLAN_VERSION,
      generator: { type: 'manual', version: '1' },
      output: planOutputFor(project),
      sections: [{ id: 's1', type: 'opening', start: 0, end: 6 }],
      clips: [
        { id: 'c1', photoId: a.id, start: 0, end: 3.5, section: 's1', transition: { type: 'cut', duration: 0 }, motion: { type: 'zoom-in', intensity: 0.4 } },
        { id: 'c2', photoId: b.id, start: 3, end: 6, section: 's1', transition: { type: 'crossfade', duration: 0.5 }, motion: { type: 'pan-left', intensity: 0.4 } },
      ],
      video: { fadeIn: 0.5, fadeOut: 0.5, letterbox: false },
      audio: { musicId: music.id, startOffset: 0, fadeIn: 0.3, fadeOut: 1, volume: 1 },
      overlays: [],
    }

    const bad = await api('PUT', `/api/projects/${project.id}/plan`, { json: { plan: { ...plan, clips: [{ ...plan.clips[0], photoId: randomUUID() }, plan.clips[1]] } } })
    assert.equal(bad.status, 422)
    assert.equal(bad.body.error.code, 'INVALID_PLAN')
    assert.ok(bad.body.error.details.some((e) => e.message.includes('not in the project')))

    const good = await api('PUT', `/api/projects/${project.id}/plan`, { json: { plan } })
    assert.equal(good.status, 200, JSON.stringify(good.body))
    const loaded = await api('GET', `/api/projects/${project.id}/plan`)
    assert.equal(loaded.body.validation.valid, true)

    // Removing a referenced photo makes the saved plan stale; GET reports it instead of hiding it.
    await api('DELETE', `/api/projects/${project.id}/media/${b.id}`)
    const stale = await api('GET', `/api/projects/${project.id}/plan`)
    assert.equal(stale.body.validation.valid, false)

    const stateless = await api('POST', '/api/plans/validate', { json: { plan: { version: 1 } } })
    assert.equal(stateless.status, 200)
    assert.equal(stateless.body.valid, false)
  })
})

describe('director', () => {
  it('refuses to generate until the project is ready, then generates, saves and reports status', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    let project = await newProject('Director')
    project = (await api('PUT', `/api/projects/${project.id}`, {
      json: { project: { ...project, output: { ...project.output, durationPreset: 15 }, director: { ...project.director, instructions: 'Start slowly, then a fast beat drop. Add slow motion.' } } },
    })).body.project

    const none = await api('GET', '/api/projects/' + project.id + '/plan')
    assert.equal(none.status, 200, 'no plan yet is a normal state')
    assert.equal(none.body.plan, null)

    const early = await api('POST', `/api/projects/${project.id}/plan/generate`, { json: {} })
    assert.equal(early.status, 409)
    assert.equal(early.body.error.code, 'NOT_READY')

    await upload(project.id, 'photo', 'wide.jpg')
    await upload(project.id, 'photo', 'tall.png')
    await upload(project.id, 'photo', 'fractal.webp')
    const shortTrack = await upload(project.id, 'music', 'short.wav')
    assert.equal(shortTrack.status, 201)
    const tooShort = await api('POST', `/api/projects/${project.id}/plan/generate`, { json: {} })
    assert.equal(tooShort.status, 409, 'an 8s track cannot cover a 15s video')
    assert.match(tooShort.body.error.message, /shorter than the 15s video/)

    await upload(project.id, 'music', 'song.mp3')
    const generated = await api('POST', `/api/projects/${project.id}/plan/generate`, { json: {} })
    assert.equal(generated.status, 200, JSON.stringify(generated.body))
    assert.equal(generated.body.validation.valid, true)
    assert.equal(generated.body.plan.clips.length, 3)
    assert.ok(generated.body.plan.notes.some((n) => n.type === 'unsupported' && n.message.includes('Slow motion')))
    assert.equal(generated.body.planInfo.stale, false)

    const listed = (await api('GET', '/api/projects')).body.projects.find((p) => p.id === project.id)
    assert.equal(listed.planInfo.clipCount, 3)
    assert.equal(listed.planInfo.valid, true)
    const onDisk = JSON.parse(await readFile(path.join(dataDir, 'projects', project.id, 'project.json'), 'utf8'))
    assert.equal(onDisk.planInfo, undefined, 'plan summary is never written into project.json')

    // A manual edit made with the shared edit operations is accepted by the server.
    const current = (await api('GET', `/api/projects/${project.id}`)).body.project
    const edited = setClipHold(generated.body.plan, 0, 6, current)
    const saved = await api('PUT', `/api/projects/${project.id}/plan`, { json: { plan: edited } })
    assert.equal(saved.status, 200, JSON.stringify(saved.body))
    assert.equal(saved.body.planInfo.edited, true)

    // Changing the instructions makes the saved plan stale.
    await api('PUT', `/api/projects/${project.id}`, { json: { project: { ...current, director: { ...current.director, instructions: 'Hard cuts only.' } } } })
    const stale = await api('GET', `/api/projects/${project.id}/plan`)
    assert.equal(stale.body.planInfo.stale, true)

    const unknown = await api('POST', `/api/projects/${project.id}/plan/generate`, { json: { provider: 'gpt' } })
    assert.equal(unknown.status, 400)
  })
})

describe('music analysis', () => {
  it('analyses a 120 BPM track, caches it, invalidates it when the music changes and feeds the planner', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    let project = await newProject('Analysis')
    assert.equal((await api('POST', `/api/projects/${project.id}/analysis`, { json: {} })).status, 409, 'no music yet')

    const music = (await upload(project.id, 'music', 'beat120.mp3')).body.item
    const none = await api('GET', `/api/projects/${project.id}/analysis`)
    assert.equal(none.body.analysis, null)
    assert.equal(none.body.reason, 'NOT_ANALYZED')

    const first = await api('POST', `/api/projects/${project.id}/analysis`, { json: {} })
    assert.equal(first.status, 200, JSON.stringify(first.body))
    const a = first.body.analysis
    assert.ok(Math.abs(a.tempo.bpm - 120) < 2.5, `tempo ${a.tempo.bpm}`)
    assert.equal(a.beatsReliable, true)
    assert.ok(a.beats.length >= 36, `${a.beats.length} beats`)
    assert.equal(a.musicId, music.id)
    assert.equal(first.body.cached, false)
    assert.equal(first.body.analysisInfo.reliable, true)

    const again = await api('POST', `/api/projects/${project.id}/analysis`, { json: {} })
    assert.equal(again.body.cached, true, 'second request uses the cached result')
    const forced = await api('POST', `/api/projects/${project.id}/analysis`, { json: { force: true } })
    assert.equal(forced.body.cached, false)

    project = (await api('GET', `/api/projects/${project.id}`)).body.project
    assert.ok(Math.abs(project.analysisInfo.bpm - 120) < 2.5)
    const onDisk = JSON.parse(await readFile(path.join(dataDir, 'projects', project.id, 'project.json'), 'utf8'))
    assert.equal(onDisk.analysisInfo, undefined, 'analysis summary is never written into project.json')

    // The planner uses the beats.
    project = (await api('PUT', `/api/projects/${project.id}`, {
      json: { project: { ...project, output: { ...project.output, durationPreset: 15 }, director: { ...project.director, syncMode: 'strict', instructions: '' } } },
    })).body.project
    await upload(project.id, 'photo', 'wide.jpg')
    await upload(project.id, 'photo', 'tall.png')
    await upload(project.id, 'photo', 'fractal.webp')
    const generated = await api('POST', `/api/projects/${project.id}/plan/generate`, { json: {} })
    assert.equal(generated.status, 200, JSON.stringify(generated.body))
    assert.ok(generated.body.plan.beats.positions.length >= 25)

    // Replacing the music makes the stored analysis stale.
    await upload(project.id, 'music', 'song.mp3')
    const stale = await api('GET', `/api/projects/${project.id}/analysis`)
    assert.equal(stale.body.analysis, null)
    assert.equal(stale.body.reason, 'STALE')
    assert.equal((await api('GET', `/api/projects/${project.id}`)).body.project.analysisInfo, undefined)
  })

  it('reports a track without a usable beat honestly', async (t) => {
    if (!hasFfmpeg) return t.skip('FFmpeg not available')
    const project = await newProject('Tone')
    await upload(project.id, 'music', 'song.mp3') // a steady 440 Hz tone
    const result = await api('POST', `/api/projects/${project.id}/analysis`, { json: {} })
    assert.equal(result.status, 200)
    assert.equal(result.body.analysis.beatsReliable, false)
    // MP3 encoding adds small periodic artifacts, so a weak tempo may be reported, but never with confidence.
    assert.ok(result.body.analysis.tempo == null || result.body.analysis.tempo.label === 'low', JSON.stringify(result.body.analysis.tempo))
  })
})
