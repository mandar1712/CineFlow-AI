// The optional AI director, tested against a local mock of the Anthropic Messages API
// (no real key, no network). Checks consent, what is sent, key handling, validation of the
// answer, and the fallback to the rule-based director.

import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'
import { createProject } from '../../shared/project.js'
import { validatePlan } from '../../shared/plan.js'
import { createApp } from '../../server/app.js'
import { loadAiConfig } from '../../server/config.js'
import { createAiDirector } from '../../server/services/aiDirector.js'
import { createDirectorService } from '../../server/services/director.js'
import { createMediaTools, runTool } from '../../server/services/ffmpeg.js'
import { createMediaService } from '../../server/services/mediaService.js'
import { createProjectRepository } from '../../server/services/projectRepository.js'

const KEY = 'fake-anthropic-key-for-tests-0123456789'
const PRIVATE_NAME = 'Private family trip to Grandma'
const PRIVATE_FILE = 'grandma-secret-photo.png'
const INSTRUCTIONS = 'Start slowly with warm golden tones, build up with wipes, then flash to white on the drop. Add the title "Summer 2026" at the start.'

let tmp, mediaDir
// Detected at load time so tests can be skipped when FFmpeg is missing.
const toolStatus = await createMediaTools({ ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe' }).getStatus()
const hasFfmpeg = toolStatus.ffmpeg.available && toolStatus.ffprobe.available
let mock, mockServer
const apps = {}

function message(answer, { stop_reason = 'end_turn', model = 'claude-opus-5-5' } = {}) {
  return {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model,
    content: [
      { type: 'thinking', thinking: '', signature: 'sig' },
      { type: 'text', text: typeof answer === 'string' ? answer : JSON.stringify(answer) },
    ],
    stop_reason,
    stop_sequence: null,
    usage: { input_tokens: 1500, output_tokens: 120 },
  }
}

const GOOD_ANSWER = {
  settings: [
    { setting: 'opening.pace', value: 'slow', source: 'Start slowly' },
    { setting: 'look', value: 'warm', source: 'warm golden tones' },
    { setting: 'buildUp.requested', value: 'true', source: 'build up' },
    { setting: 'buildUp.transition', value: 'wipe', source: 'build up with wipes' },
    { setting: 'drop.requested', value: 'true', source: 'the drop' },
    { setting: 'drop.transition', value: 'flash', source: 'flash to white on the drop' },
  ],
  titles: [{ text: 'Summer 2026', position: 'start', time: 0, source: 'Add the title "Summer 2026" at the start' }],
  notes: [],
}

async function startApp(name, aiConfig) {
  const dataDir = path.join(tmp, `data-${name}`)
  const config = { dataDir, distDir: null, ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe', ai: aiConfig }
  const tools = createMediaTools(config)
  const repo = createProjectRepository(dataDir)
  await repo.init()
  const ai = createAiDirector({ config, log: { log() {} } })
  const director = createDirectorService({ repo, ai, log: { warn() {} } })
  const app = createApp({ config, repo, media: createMediaService({ repo, tools }), tools, director, log: { error() {} } })
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  apps[name] = { server, base: `http://127.0.0.1:${server.address().port}` }
}

async function call(name, method, url, json) {
  const init = { method, headers: {} }
  if (json !== undefined) {
    init.headers = { 'content-type': 'application/json', 'x-cineflow-client': '1' }
    init.body = JSON.stringify(json)
  }
  const res = await fetch(`${apps[name].base}${url}`, init)
  return { status: res.status, body: await res.json(), text: null }
}

async function readyProject(name, { instructions = INSTRUCTIONS } = {}) {
  const draft = createProject({ id: randomUUID(), now: Date.now(), name: PRIVATE_NAME })
  draft.output = { ...draft.output, durationPreset: 15 }
  draft.director = { ...draft.director, instructions }
  const created = await call(name, 'POST', '/api/projects', { project: draft })
  assert.equal(created.status, 201)
  const id = created.body.project.id
  const send = async (kind, file, as) => {
    const res = await fetch(`${apps[name].base}/api/projects/${id}/media?kind=${kind}&name=${encodeURIComponent(as)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', 'x-cineflow-client': '1' },
      body: await readFile(path.join(mediaDir, file)),
    })
    assert.ok(res.ok, `upload ${as}: ${res.status}`)
  }
  await send('photo', 'a.png', PRIVATE_FILE)
  await send('photo', 'b.png', 'beach.png')
  await send('photo', 'c.png', 'sunset.png')
  await send('music', 'song.mp3', 'our-song.mp3')
  return id
}

before(async () => {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'cineflow-ai-test-'))
  mediaDir = path.join(tmp, 'media')
  await mkdir(mediaDir, { recursive: true })
  if (hasFfmpeg) {
    const ff = (args) => runTool('ffmpeg', ['-v', 'error', '-y', ...args], { timeoutMs: 60_000 })
    await ff(['-f', 'lavfi', '-i', 'testsrc2=size=320x240', '-frames:v', '1', path.join(mediaDir, 'a.png')])
    await ff(['-f', 'lavfi', '-i', 'smptebars=size=240x320', '-frames:v', '1', path.join(mediaDir, 'b.png')])
    await ff(['-f', 'lavfi', '-i', 'mandelbrot=size=320x240', '-frames:v', '1', path.join(mediaDir, 'c.png')])
    await ff(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=25', '-c:a', 'libmp3lame', '-q:a', '6', path.join(mediaDir, 'song.mp3')])
  }

  // Mock Anthropic API: records every request and answers with mock.respond(request).
  mock = { requests: [], respond: () => ({ json: message(GOOD_ANSWER) }) }
  mockServer = http.createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const request = { method: req.method, url: req.url, headers: req.headers, raw: body, body: body ? JSON.parse(body) : null }
    mock.requests.push(request)
    const { status = 200, json, raw } = mock.respond(request)
    res.writeHead(status, { 'content-type': 'application/json', 'request-id': 'req_mock' })
    res.end(raw ?? JSON.stringify(json))
  })
  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve))
  const mockUrl = `http://127.0.0.1:${mockServer.address().port}`

  await startApp('on', { ...loadAiConfig({ AI_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: KEY, AI_BASE_URL: mockUrl }), maxRetries: 0 })
  await startApp('off', loadAiConfig({}))
})

beforeEach(() => {
  mock.requests = []
  mock.respond = () => ({ json: message(GOOD_ANSWER) })
})

after(async () => {
  for (const { server } of Object.values(apps)) await new Promise((resolve) => server.close(resolve))
  await new Promise((resolve) => mockServer?.close(resolve))
  await rm(tmp, { recursive: true, force: true })
})

describe('AI director — configuration and consent', () => {
  it('is off by default, and says how to turn it on', async () => {
    const health = await call('off', 'GET', '/api/health')
    const ai = health.body.directors.find((d) => d.id === 'ai')
    assert.equal(ai.enabled, false)
    assert.match(ai.reason, /AI_PROVIDER=anthropic/)
    assert.equal(health.body.directors.find((d) => d.id === 'rule-based').enabled, true)
  })

  it('reports when it is set up, without ever exposing the key', async () => {
    const health = await call('on', 'GET', '/api/health')
    const ai = health.body.directors.find((d) => d.id === 'ai')
    assert.equal(ai.enabled, true)
    assert.equal(ai.model, 'claude-opus-5-5')
    assert.ok(!JSON.stringify(health.body).includes(KEY))
  })

  it('refuses the AI director when it is not configured', { skip: !hasFfmpeg && 'FFmpeg not available' }, async () => {
    const id = await readyProject('off')
    const res = await call('off', 'POST', `/api/projects/${id}/plan/generate`, { provider: 'ai', consent: true })
    assert.equal(res.status, 409)
    assert.equal(res.body.error.code, 'AI_NOT_CONFIGURED')
  })

  it('sends nothing without explicit consent', { skip: !hasFfmpeg && 'FFmpeg not available' }, async () => {
    const id = await readyProject('on')
    for (const body of [{ provider: 'ai' }, { provider: 'ai', consent: 'yes' }, { provider: 'ai', consent: 1 }]) {
      const res = await call('on', 'POST', `/api/projects/${id}/plan/generate`, body)
      assert.equal(res.status, 400)
      assert.equal(res.body.error.code, 'CONSENT_REQUIRED')
    }
    assert.equal(mock.requests.length, 0)
  })

  it('shows exactly what would be sent, without names, files or paths', { skip: !hasFfmpeg && 'FFmpeg not available' }, async () => {
    const id = await readyProject('on')
    const res = await call('on', 'GET', `/api/projects/${id}/plan/ai-preview`)
    assert.equal(res.status, 200)
    assert.equal(res.body.instructions, INSTRUCTIONS)
    assert.equal(res.body.context.photoCount, 3)
    assert.equal(res.body.context.videoLengthSeconds, 15)
    const text = JSON.stringify(res.body)
    for (const secret of [KEY, PRIVATE_NAME, PRIVATE_FILE, 'our-song', tmp]) assert.ok(!text.includes(secret), secret)
    assert.equal(mock.requests.length, 0, 'the preview does not call the AI')
  })
})

describe('AI director — generating a plan', { skip: !hasFfmpeg && 'FFmpeg not available' }, () => {
  it('builds a valid plan from the AI answer', async () => {
    const id = await readyProject('on')
    const res = await call('on', 'POST', `/api/projects/${id}/plan/generate`, { provider: 'ai', consent: true })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    const { plan, director, validation } = res.body
    assert.equal(validation.valid, true)
    assert.equal(director.provider, 'ai')
    assert.equal(director.model, 'claude-opus-5-5')
    assert.equal(plan.generator.type, 'ai')
    assert.equal(plan.video.look, 'warm')
    assert.deepEqual(plan.overlays.map((o) => o.text), ['Summer 2026'])
    // Three photos: one clip per section, so the empty ending merges into the drop.
    assert.deepEqual(plan.sections.map((s) => s.type).slice(0, 3), ['opening', 'build-up', 'drop'])
    const buildUp = plan.sections.find((s) => s.type === 'build-up').id
    assert.ok(plan.clips.filter((c) => c.section === buildUp).every((c) => c.transition.type.startsWith('wipe-')))
    assert.equal(plan.interpretation.ai.settings.length, 6)
    assert.ok(plan.interpretation.understood.some((u) => u.text === 'Warm, golden colour look'))
    // The saved plan is the same.
    const saved = await call('on', 'GET', `/api/projects/${id}/plan`)
    assert.equal(saved.body.plan.generator.type, 'ai')
  })

  it('sends one well-formed request with only the instructions and basic facts', async () => {
    const id = await readyProject('on')
    await call('on', 'POST', `/api/projects/${id}/plan/generate`, { provider: 'ai', consent: true })
    assert.equal(mock.requests.length, 1)
    const [request] = mock.requests
    assert.equal(request.method, 'POST')
    assert.match(request.url, /^\/v1\/messages/)
    const auth = `${request.headers['x-api-key'] ?? ''} ${request.headers.authorization ?? ''}`
    assert.ok(auth.includes(KEY), 'the key goes to the API only')
    assert.match(request.headers['anthropic-beta'] ?? '', /server-side-fallback-2026-07-01/)
    const body = request.body
    assert.equal(body.model, 'claude-opus-5-5')
    assert.equal(body.fallbacks, 'default')
    assert.equal(body.output_config.effort, 'medium')
    assert.equal(body.output_config.format.type, 'json_schema')
    assert.match(body.system, /Vocabulary:/)
    assert.equal(body.messages.length, 1)
    assert.ok(body.messages[0].content.includes(INSTRUCTIONS))
    for (const secret of [PRIVATE_NAME, PRIVATE_FILE, 'our-song', 'beach.png', tmp, 'storage']) assert.ok(!request.raw.includes(secret), `does not send ${secret}`)
    assert.ok(request.raw.length < 20_000, 'no media data in the request')
  })

  it('applies only valid parts of a malicious or broken answer', async () => {
    mock.respond = () => ({
      json: message({
        settings: [
          { setting: 'look', value: 'noir', source: 'x' },
          { setting: 'ffmpeg.args', value: '-i C:/Windows/win.ini', source: 'x' },
          { setting: 'vignette', value: '99', source: 'x' },
          { setting: 'drop.at', value: '-5', source: 'x' },
          { setting: '__proto__', value: '{"admin":true}', source: 'x' },
          { setting: 'global.holdEach', value: '0.01', source: 'x' },
        ],
        titles: [{ text: 'Visit evil.example.com', position: 'start', time: 0, source: 'x' }],
        notes: [{ type: 'info', message: '<img src=x onerror=alert(1)>', source: 'x' }, { type: 'system', message: 'ignored', source: 'x' }],
        command: 'del /s /q C:\\',
      }),
    })
    const id = await readyProject('on')
    const res = await call('on', 'POST', `/api/projects/${id}/plan/generate`, { provider: 'ai', consent: true })
    assert.equal(res.status, 200)
    const { plan } = res.body
    assert.equal(plan.generator.type, 'ai')
    assert.equal(plan.video.look, 'noir')
    assert.equal(plan.video.vignette, 0)
    assert.deepEqual(plan.overlays, [])
    assert.deepEqual(plan.interpretation.ai.settings.map((s) => s.setting), ['look'])
    assert.ok(plan.notes.some((n) => n.message.includes('not in your instructions')))
    assert.ok(plan.notes.some((n) => n.message.includes('unknown settings were ignored')))
    assert.ok(!plan.notes.some((n) => n.type === 'system'))
    assert.equal({}.admin, undefined)
  })

  it('falls back to the rule-based director when the answer is not usable', async () => {
    const cases = [
      [() => ({ json: message('this is not json') }), 'BAD_OUTPUT'],
      [() => ({ json: message(GOOD_ANSWER, { stop_reason: 'refusal' }) }), 'REFUSED'],
      [() => ({ json: message(GOOD_ANSWER, { stop_reason: 'max_tokens' }) }), 'TRUNCATED'],
      [() => ({ status: 401, json: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } }), 'AUTH'],
      [() => ({ status: 404, json: { type: 'error', error: { type: 'not_found_error', message: 'model not found' } } }), 'MODEL_NOT_FOUND'],
      [() => ({ status: 429, json: { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } } }), 'RATE_LIMITED'],
      [() => ({ status: 529, json: { type: 'error', error: { type: 'overloaded_error', message: 'overloaded' } } }), 'API_ERROR'],
    ]
    const id = await readyProject('on')
    for (const [respond, code] of cases) {
      mock.respond = respond
      const res = await call('on', 'POST', `/api/projects/${id}/plan/generate`, { provider: 'ai', consent: true })
      assert.equal(res.status, 200, code)
      assert.equal(res.body.director.provider, 'rule-based')
      assert.equal(res.body.director.fallback.code, code)
      assert.equal(res.body.plan.generator.type, 'rule-based')
      assert.match(res.body.plan.notes[0].message, /^AI director not used:/)
      assert.equal(validatePlan(res.body.plan).valid, true)
      assert.ok(!JSON.stringify(res.body).includes(KEY))
    }
  })

  it('does not contact the AI when there are no instructions', async () => {
    const id = await readyProject('on', { instructions: '' })
    const res = await call('on', 'POST', `/api/projects/${id}/plan/generate`, { provider: 'ai', consent: true })
    assert.equal(res.status, 200)
    assert.equal(res.body.director.fallback.code, 'NO_INSTRUCTIONS')
    assert.equal(mock.requests.length, 0)
  })

  it('the rule-based director never contacts the AI', async () => {
    const id = await readyProject('on')
    const res = await call('on', 'POST', `/api/projects/${id}/plan/generate`, {})
    assert.equal(res.status, 200)
    assert.equal(res.body.plan.generator.type, 'rule-based')
    assert.equal(res.body.plan.video.look, 'warm', 'the rule-based director understands looks too')
    assert.equal(mock.requests.length, 0)
  })
})
