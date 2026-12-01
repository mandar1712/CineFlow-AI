// Title font selection: system fonts first, then the bundled open-licence font.

import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { describe, it } from 'node:test'
import { BUNDLED_FONT, findTitleFont } from '../../server/render/fonts.js'

describe('title font', () => {
  it('ships a bundled fallback font', () => {
    assert.ok(existsSync(BUNDLED_FONT), BUNDLED_FONT)
  })

  it('prefers a system font, then the bundled font, and honours CINEFLOW_FONT_FILE', () => {
    const only = (...files) => (file) => files.includes(file)
    assert.equal(findTitleFont('win32', {}, only('C:\\Windows\\Fonts\\arialbd.ttf', BUNDLED_FONT)), 'C:\\Windows\\Fonts\\arialbd.ttf')
    assert.equal(findTitleFont('linux', {}, only(BUNDLED_FONT)), BUNDLED_FONT)
    assert.equal(findTitleFont('darwin', { CINEFLOW_FONT_FILE: '/my/font.ttf' }, only('/my/font.ttf', BUNDLED_FONT)), '/my/font.ttf')
    assert.equal(findTitleFont('linux', {}, () => false), null)
  })

  it('finds the Windows system font on Windows', { skip: process.platform !== 'win32' && 'Windows only' }, () => {
    assert.match(findTitleFont() ?? '', /^C:\\Windows\\Fonts\\(segoeuib|arialbd|segoeui|arial)\.ttf$/i)
  })
})
