import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { moveItem } from '../src/utils/array.js'
import { formatBytes, formatDuration, formatRelativeTime, pluralize } from '../src/utils/format.js'
import { matchRoute, splitHash } from '../src/utils/routes.js'

describe('formatDuration', () => {
  it('formats seconds as m:ss or h:mm:ss', () => {
    assert.equal(formatDuration(0), '0:00')
    assert.equal(formatDuration(75.9), '1:15')
    assert.equal(formatDuration(3725), '1:02:05')
    assert.equal(formatDuration(-1), '–:––')
    assert.equal(formatDuration(NaN), '–:––')
  })
})

describe('formatBytes', () => {
  it('uses binary units', () => {
    assert.equal(formatBytes(512), '512 B')
    assert.equal(formatBytes(1536), '1.5 KB')
    assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB')
    assert.equal(formatBytes(250 * 1024 * 1024), '250 MB')
  })
})

describe('formatRelativeTime', () => {
  const now = Date.UTC(2026, 10, 30, 12)
  it('describes recent times', () => {
    assert.equal(formatRelativeTime(now - 10_000, now), 'Just now')
    assert.equal(formatRelativeTime(now - 5 * 60_000, now), '5 min ago')
    assert.equal(formatRelativeTime(now - 3 * 3_600_000, now), '3 hours ago')
    assert.equal(formatRelativeTime(now - 26 * 3_600_000, now), 'Yesterday')
    assert.equal(formatRelativeTime(now - 3 * 86_400_000, now), '3 days ago')
    assert.equal(formatRelativeTime(0, now), 'Unknown')
  })
})

describe('pluralize', () => {
  it('handles one and many', () => {
    assert.equal(pluralize(1, 'photo'), '1 photo')
    assert.equal(pluralize(3, 'photo'), '3 photos')
  })
})

describe('moveItem', () => {
  it('moves items and ignores invalid moves', () => {
    assert.deepEqual(moveItem(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a'])
    assert.deepEqual(moveItem(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b'])
    const list = ['a', 'b']
    assert.equal(moveItem(list, 0, 5), list)
    assert.equal(moveItem(list, 1, 1), list)
  })
})

describe('routing', () => {
  it('splits hashes into path and query', () => {
    assert.deepEqual(splitHash(''), { path: '/', query: {} })
    assert.deepEqual(splitHash('#/new?template=travel-reel'), { path: '/new', query: { template: 'travel-reel' } })
    assert.deepEqual(splitHash('#/projects/'), { path: '/projects', query: {} })
  })

  it('matches known routes', () => {
    assert.equal(matchRoute('/').name, 'dashboard')
    assert.equal(matchRoute('/new').name, 'newProject')
    assert.equal(matchRoute('/projects').name, 'projects')
    assert.deepEqual(matchRoute('/projects/abc'), { name: 'project', params: { projectId: 'abc', step: null } })
    assert.deepEqual(matchRoute('/projects/abc/6'), { name: 'project', params: { projectId: 'abc', step: 6 } })
    assert.equal(matchRoute('/projects/abc/11').name, 'notFound')
    assert.equal(matchRoute('/projects/abc/x').name, 'notFound')
    assert.equal(matchRoute('/nope').name, 'notFound')
  })
})
