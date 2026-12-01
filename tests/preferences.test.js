// Settings and presets shared between the app window and browsers (merge rules and the API).

import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { mergePreferences } from '../src/services/preferencesMerge.js'
import { createApp } from '../server/app.js'
import { createProjectRepository } from '../server/services/projectRepository.js'

const preset = (id) => ({ id, name: `Preset ${id}`, director: {}, createdAt: 1 })
const local = (over = {}) => ({ settings: { theme: 'local' }, presets: [], hasSettings: false, hasPresets: false, ...over })

describe('mergePreferences', () => {
  it('uploads this browser’s settings and presets when the server has none, only if the user changed them', () => {
    assert.deepEqual(mergePreferences({ server: null, local: local(), firstSync: true }).push, false)
    const result = mergePreferences({ server: null, local: local({ hasSettings: true, presets: [preset('a')], hasPresets: true }), firstSync: true })
    assert.equal(result.push, true)
    assert.deepEqual(result.presets.map((p) => p.id), ['a'])
  })

  it('the server copy wins; on a browser’s first sync its own presets are added, not lost', () => {
    const server = { settings: { theme: 'server' }, presets: [preset('s')] }
    const first = mergePreferences({ server, local: local({ hasSettings: true, presets: [preset('s'), preset('b')], hasPresets: true }), firstSync: true })
    assert.deepEqual(first.settings, { theme: 'server' })
    assert.deepEqual(first.presets.map((p) => p.id), ['s', 'b'])
    assert.equal(first.push, true)
    // After the first sync, a preset deleted elsewhere is not brought back by an old browser copy.
    const later = mergePreferences({ server: { settings: { theme: 'server' }, presets: [] }, local: local({ presets: [preset('b')], hasPresets: true }), firstSync: false })
    assert.deepEqual(later.presets, [])
    assert.equal(later.push, false)
  })

  it('keeps local settings when the server only has presets', () => {
    const result = mergePreferences({ server: { presets: [] }, local: local({ hasSettings: true }), firstSync: true })
    assert.deepEqual(result.settings, { theme: 'local' })
    assert.equal(result.push, true)
  })
})

describe('/api/preferences', () => {
  let tmp, server, base
  before(async () => {
    tmp = await mkdtemp(path.join(os.tmpdir(), 'cineflow-prefs-'))
    const config = { dataDir: tmp, distDir: null }
    const repo = createProjectRepository(tmp)
    await repo.init()
    const app = createApp({ config, repo, log: { error() {} } })
    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s))
    })
    base = `http://127.0.0.1:${server.address().port}/api/preferences`
  })
  after(async () => {
    await new Promise((resolve) => server.close(resolve))
    await rm(tmp, { recursive: true, force: true })
  })
  const put = (body, headers = { 'x-cineflow-client': '1' }) => fetch(base, { method: 'PUT', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })

  it('starts empty, saves to the project folder and reads back', async () => {
    assert.deepEqual(await (await fetch(base)).json(), { preferences: null })
    const res = await put({ preferences: { settings: { reduceMotion: true }, presets: [preset('a')], extra: 'dropped' } })
    assert.equal(res.status, 200)
    const { preferences } = await (await fetch(base)).json()
    assert.deepEqual(preferences.settings, { reduceMotion: true })
    assert.deepEqual(preferences.presets.map((p) => p.id), ['a'])
    assert.equal(preferences.extra, undefined)
    const onDisk = JSON.parse(await readFile(path.join(tmp, 'preferences.json'), 'utf8'))
    assert.equal(onDisk.presets.length, 1)
  })

  it('rejects bad shapes, oversized data and requests without the client header', async () => {
    assert.equal((await put({ preferences: { settings: [] } })).status, 400)
    assert.equal((await put({ preferences: { presets: 'x' } })).status, 400)
    assert.equal((await put({ preferences: 'x' })).status, 400)
    assert.equal((await put({ preferences: { presets: Array.from({ length: 201 }, (_, i) => preset(String(i))) } })).status, 400)
    assert.equal((await put({ preferences: { settings: { big: 'x'.repeat(300_000) } } })).status, 400)
    assert.equal((await put({ preferences: { settings: {} } }, {})).status, 403)
  })
})
