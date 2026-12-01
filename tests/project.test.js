import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DEFAULT_DIRECTOR, PROJECT_NAME_MAX } from '../shared/constants.js'
import {
  createProject,
  deriveProjectStatus,
  duplicateProject,
  getReadiness,
  normalizeProject,
  validateProjectName,
} from '../shared/project.js'
import { BUILT_IN_TEMPLATES, findTemplate } from '../shared/templates.js'

const photo = (id, extra = {}) => ({ id, name: `${id}.jpg`, size: 1000, width: 4000, height: 3000, ...extra })
const music = { id: 'm1', name: 'track.mp3', size: 5000, duration: 120 }

describe('validateProjectName', () => {
  it('requires a non-empty name within the limit', () => {
    assert.equal(validateProjectName('Goa Trip'), null)
    assert.ok(validateProjectName(''))
    assert.ok(validateProjectName('   '))
    assert.ok(validateProjectName('x'.repeat(PROJECT_NAME_MAX + 1)))
  })
})

describe('createProject', () => {
  it('applies defaults and starts at the photo step', () => {
    const project = createProject({ id: 'p1', now: 1000, name: 'Trip' })
    assert.equal(project.id, 'p1')
    assert.equal(project.createdAt, 1000)
    assert.equal(project.currentStep, 2)
    assert.deepEqual(project.director, DEFAULT_DIRECTOR)
    assert.deepEqual(project.photos, [])
    assert.equal(project.music, null)
  })

  it('applies user defaults and lets a template override them', () => {
    const template = findTemplate('wedding-story')
    const project = createProject({
      id: 'p2',
      now: 1,
      name: 'Wedding',
      defaults: { output: { resolution: '720p', aspectRatio: '1:1' }, director: { style: 'travel' } },
      template,
    })
    assert.equal(project.output.resolution, '720p')
    assert.equal(project.output.aspectRatio, template.output.aspectRatio)
    assert.equal(project.output.durationPreset, template.output.durationPreset)
    assert.equal(project.director.style, 'wedding')
    assert.equal(project.director.instructions, template.director.instructions)
    assert.equal(project.templateId, 'wedding-story')
  })

  it('every built-in template produces a valid, ready-to-fill project', () => {
    for (const template of BUILT_IN_TEMPLATES) {
      const project = createProject({ id: template.id, now: 1, name: template.name, template })
      assert.equal(project.director.style, template.director.style, template.id)
      assert.equal(getReadiness(project).find((i) => i.id === 'output').ok, true, template.id)
    }
  })
})

describe('normalizeProject (load)', () => {
  it('survives a JSON save/load round trip unchanged', () => {
    const project = normalizeProject({
      ...createProject({ id: 'p1', now: 5, name: 'Trip' }),
      photos: [photo('a', { format: 'JPEG', addedAt: 7 }), photo('b')],
      music,
    })
    const loaded = normalizeProject(JSON.parse(JSON.stringify(project)))
    assert.deepEqual(loaded, project)
  })

  it('drops unusable records and repairs bad fields', () => {
    assert.equal(normalizeProject(null), null)
    assert.equal(normalizeProject({ name: 'no id' }), null)
    const repaired = normalizeProject({
      id: 'x',
      name: '   ',
      currentStep: 42,
      photos: [photo('a'), photo('a'), { name: 'missing id' }, null],
      music: { name: 'no id' },
      director: { style: 'unknown', instructions: 'keep me' },
    })
    assert.equal(repaired.name, 'Untitled project')
    assert.equal(repaired.currentStep, 1)
    assert.deepEqual(repaired.photos.map((p) => p.id), ['a'])
    assert.equal(repaired.music, null)
    assert.equal(repaired.director.style, DEFAULT_DIRECTOR.style)
    assert.equal(repaired.director.instructions, 'keep me')
  })
})

describe('duplicateProject', () => {
  it('copies content under a new id without export history', () => {
    const source = normalizeProject({
      ...createProject({ id: 'p1', now: 1, name: 'Trip' }),
      photos: [photo('a')],
      exports: [{ id: 'e1' }],
    })
    const copy = duplicateProject(source, { id: 'p2', now: 99 })
    assert.equal(copy.id, 'p2')
    assert.equal(copy.name, 'Trip (copy)')
    assert.equal(copy.createdAt, 99)
    assert.deepEqual(copy.photos, source.photos)
    assert.notEqual(copy.photos, source.photos)
    assert.deepEqual(copy.exports, [])
  })

  it('keeps long names within the limit', () => {
    const source = createProject({ id: 'p1', now: 1, name: 'x'.repeat(PROJECT_NAME_MAX) })
    const copy = duplicateProject(source, { id: 'p2', now: 2 })
    assert.ok(copy.name.length <= PROJECT_NAME_MAX)
    assert.ok(copy.name.endsWith(' (copy)'))
  })
})

describe('readiness and status', () => {
  it('is a draft until photos, music and valid output are present', () => {
    const project = createProject({ id: 'p1', now: 1, name: 'Trip' })
    assert.equal(deriveProjectStatus(project), 'draft')
    project.photos = [photo('a')]
    project.music = music
    assert.equal(deriveProjectStatus(project), 'draft')
    project.photos.push(photo('b'))
    assert.equal(deriveProjectStatus(project), 'ready')
    project.output = { ...project.output, durationPreset: 'custom', customDuration: 1 }
    assert.equal(deriveProjectStatus(project), 'draft')
  })

  it('is not ready while photo or music files are missing from the project folder', () => {
    const project = normalizeProject({
      ...createProject({ id: 'p1', now: 1, name: 'Trip' }),
      photos: [photo('a'), photo('b', { missing: true }), photo('c')],
      music,
    })
    assert.equal(deriveProjectStatus(project), 'draft')
    assert.match(getReadiness(project)[0].detail, /1 of 3 photos missing/)
    const fixed = { ...project, photos: project.photos.filter((p) => !p.missing), music: { ...music, missing: true } }
    assert.equal(deriveProjectStatus(normalizeProject(fixed)), 'draft')
    assert.equal(deriveProjectStatus(normalizeProject({ ...fixed, music })), 'ready')
  })

  it('reports exported once an export exists', () => {
    const project = createProject({ id: 'p1', now: 1, name: 'Trip' })
    project.exports = [{ id: 'e1' }]
    assert.equal(deriveProjectStatus(project), 'exported')
  })
})

describe('readiness — music length', () => {
  it('is not ready when the track is shorter than the video', () => {
    const project = normalizeProject({
      ...createProject({ id: 'p1', now: 1, name: 'Trip' }),
      photos: [photo('a'), photo('b')],
      music: { ...music, duration: 12 },
    })
    const item = getReadiness(project).find((i) => i.id === 'music')
    assert.equal(item.ok, false)
    assert.match(item.detail, /shorter than the 30s video/)
  })
})
