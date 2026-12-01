import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  detectAudioFormat,
  detectImageFormat,
  getExtension,
  isLowResolutionFor,
  isSupportedAudioName,
  isSupportedImageName,
  mediaFingerprint,
} from '../shared/media.js'

const bytes = (...values) => {
  const out = new Uint8Array(16)
  values.forEach((v, i) => (out[i] = typeof v === 'string' ? v.charCodeAt(0) : v))
  return out
}
const ascii = (text, offset = 0, base = new Uint8Array(16)) => {
  for (let i = 0; i < text.length; i += 1) base[offset + i] = text.charCodeAt(i)
  return base
}

describe('file extensions', () => {
  it('extracts lower-case extensions', () => {
    assert.equal(getExtension('Photo.JPG'), 'jpg')
    assert.equal(getExtension('archive.tar.gz'), 'gz')
    assert.equal(getExtension('noext'), '')
    assert.equal(getExtension('.hidden'), '')
    assert.equal(getExtension('trailing.'), '')
  })

  it('accepts supported image names only', () => {
    for (const name of ['a.jpg', 'a.jpeg', 'a.PNG', 'a.webp']) assert.ok(isSupportedImageName(name), name)
    for (const name of ['a.gif', 'a.heic', 'a.bmp', 'a', 'a.mp3']) assert.ok(!isSupportedImageName(name), name)
  })

  it('accepts supported audio names only', () => {
    for (const name of ['a.mp3', 'a.wav', 'a.m4a', 'a.aac', 'a.ogg', 'a.opus', 'a.flac']) assert.ok(isSupportedAudioName(name), name)
    for (const name of ['a.mid', 'a.jpg', 'a.wma', 'a']) assert.ok(!isSupportedAudioName(name), name)
  })
})

describe('detectImageFormat', () => {
  it('detects JPEG, PNG and WebP signatures', () => {
    assert.equal(detectImageFormat(bytes(0xff, 0xd8, 0xff, 0xe0)), 'jpeg')
    assert.equal(detectImageFormat(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), 'png')
    assert.equal(detectImageFormat(ascii('WEBP', 8, ascii('RIFF'))), 'webp')
  })

  it('rejects unknown, RIFF-but-not-WebP and too-short data', () => {
    assert.equal(detectImageFormat(ascii('GIF89a')), null)
    assert.equal(detectImageFormat(ascii('WAVE', 8, ascii('RIFF'))), null)
    assert.equal(detectImageFormat(new Uint8Array([0xff, 0xd8, 0xff])), null)
    assert.equal(detectImageFormat(null), null)
  })
})

describe('detectAudioFormat', () => {
  it('detects common containers', () => {
    assert.equal(detectAudioFormat(ascii('ID3')), 'mp3')
    assert.equal(detectAudioFormat(ascii('WAVE', 8, ascii('RIFF'))), 'wav')
    assert.equal(detectAudioFormat(ascii('ftyp', 4)), 'm4a')
    assert.equal(detectAudioFormat(ascii('OggS')), 'ogg')
    assert.equal(detectAudioFormat(ascii('fLaC')), 'flac')
  })

  it('distinguishes raw MPEG audio from ADTS AAC by the layer bits', () => {
    assert.equal(detectAudioFormat(bytes(0xff, 0xfb, 0x90)), 'mp3') // MPEG-1 Layer III
    assert.equal(detectAudioFormat(bytes(0xff, 0xf1, 0x50)), 'm4a') // ADTS AAC (layer 00)
  })

  it('rejects images and garbage', () => {
    assert.equal(detectAudioFormat(bytes(0x89, 0x50, 0x4e, 0x47)), null)
    assert.equal(detectAudioFormat(ascii('WEBP', 8, ascii('RIFF'))), null)
    assert.equal(detectAudioFormat(new Uint8Array(4)), null)
  })
})

describe('media helpers', () => {
  it('builds case-insensitive fingerprints from name and size', () => {
    assert.equal(mediaFingerprint('IMG_1.JPG', 100), mediaFingerprint('img_1.jpg', 100))
    assert.notEqual(mediaFingerprint('img_1.jpg', 100), mediaFingerprint('img_1.jpg', 101))
  })

  it('flags photos much smaller than the output frame', () => {
    const frame = { width: 1080, height: 1920 }
    assert.equal(isLowResolutionFor({ width: 4000, height: 3000 }, frame), false)
    assert.equal(isLowResolutionFor({ width: 640, height: 480 }, frame), true)
    assert.equal(isLowResolutionFor({ width: 0, height: 0 }, frame), false)
  })
})

describe('readJpegSize', async () => {
  const { readJpegSize } = await import('../server/lib/jpeg.js')
  it('reads dimensions from the start-of-frame marker', () => {
    // SOI, APP0 (length 16), SOF0 with height 480, width 640
    const app0 = [0xff, 0xe0, 0x00, 0x10, ...new Array(14).fill(0)]
    const sof = [0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, ...new Array(9).fill(0)]
    assert.deepEqual(readJpegSize(Buffer.from([0xff, 0xd8, ...app0, ...sof])), { width: 640, height: 480 })
  })

  it('returns null for non-JPEG data', () => {
    assert.equal(readJpegSize(Buffer.from('not a jpeg at all')), null)
    assert.equal(readJpegSize(null), null)
  })
})
