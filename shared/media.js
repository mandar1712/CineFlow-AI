// Media format rules shared by the browser and (later) the Node backend.
// Format detection inspects file signatures ("magic bytes") so a renamed or
// corrupted file is caught even when its extension looks valid.

export const IMAGE_FORMATS = {
  jpeg: { label: 'JPEG', extensions: ['jpg', 'jpeg'], mime: 'image/jpeg' },
  png: { label: 'PNG', extensions: ['png'], mime: 'image/png' },
  webp: { label: 'WebP', extensions: ['webp'], mime: 'image/webp' },
}

export const AUDIO_FORMATS = {
  mp3: { label: 'MP3', extensions: ['mp3'] },
  wav: { label: 'WAV', extensions: ['wav'] },
  m4a: { label: 'M4A / AAC', extensions: ['m4a', 'mp4', 'aac'] },
  ogg: { label: 'OGG / Opus', extensions: ['ogg', 'oga', 'opus'] },
  flac: { label: 'FLAC', extensions: ['flac'] },
}

export const SUPPORTED_IMAGE_EXTENSIONS = Object.values(IMAGE_FORMATS).flatMap((f) => f.extensions)
export const SUPPORTED_AUDIO_EXTENSIONS = Object.values(AUDIO_FORMATS).flatMap((f) => f.extensions)

export const IMAGE_ACCEPT = SUPPORTED_IMAGE_EXTENSIONS.map((ext) => `.${ext}`).join(',')
export const AUDIO_ACCEPT = SUPPORTED_AUDIO_EXTENSIONS.map((ext) => `.${ext}`).join(',')

export const MEDIA_LIMITS = {
  maxImageBytes: 40 * 1024 * 1024,
  maxImageMegapixels: 100,
  maxPhotosPerProject: 150,
  maxAudioBytes: 200 * 1024 * 1024,
  thumbnailEdge: 360,
}

export const MEDIA_ERRORS = {
  UNSUPPORTED_IMAGE: 'Unsupported image format. Use JPG, PNG or WebP.',
  UNSUPPORTED_AUDIO: 'Unsupported audio format. Use MP3, WAV, M4A, AAC, OGG, Opus or FLAC.',
  NOT_AN_IMAGE: 'The file contents are not a valid JPG, PNG or WebP image.',
  NOT_AUDIO: 'The file contents do not look like a supported audio file.',
  IMAGE_TOO_LARGE: 'The image is larger than the 40 MB limit.',
  IMAGE_TOO_MANY_PIXELS: 'The image exceeds 100 megapixels.',
  AUDIO_TOO_LARGE: 'The audio file is larger than the 200 MB limit.',
  DECODE_FAILED: 'The file could not be decoded. It may be corrupted.',
  AUDIO_UNREADABLE: 'The audio could not be read. It may be corrupted or use an unsupported codec.',
  EMPTY_FILE: 'The file is empty.',
  DUPLICATE: 'This file is already in the project.',
  LIMIT_REACHED: 'The project already has the maximum of 150 photos.',
}

export function getExtension(fileName) {
  const name = String(fileName ?? '')
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return ''
  return name.slice(dot + 1).toLowerCase()
}

export function isSupportedImageName(fileName) {
  return SUPPORTED_IMAGE_EXTENSIONS.includes(getExtension(fileName))
}

export function isSupportedAudioName(fileName) {
  return SUPPORTED_AUDIO_EXTENSIONS.includes(getExtension(fileName))
}

function ascii(bytes, start, length) {
  let out = ''
  for (let i = start; i < start + length && i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i])
  }
  return out
}

/** Detects an image format from the first bytes of a file. Returns a key of IMAGE_FORMATS or null. */
export function detectImageFormat(bytes) {
  if (!bytes || bytes.length < 12) return null
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg'
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return 'png'
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return 'webp'
  return null
}

/** Detects an audio container from the first bytes of a file. Returns a key of AUDIO_FORMATS or null. */
export function detectAudioFormat(bytes) {
  if (!bytes || bytes.length < 12) return null
  if (ascii(bytes, 0, 3) === 'ID3') return 'mp3'
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WAVE') return 'wav'
  if (ascii(bytes, 4, 4) === 'ftyp') return 'm4a'
  if (ascii(bytes, 0, 4) === 'OggS') return 'ogg'
  if (ascii(bytes, 0, 4) === 'fLaC') return 'flac'
  // Frame sync: 11 set bits. Layer bits distinguish MPEG audio (mp3) from ADTS AAC (layer 00).
  if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) {
    const layer = (bytes[1] >> 1) & 0x03
    return layer === 0 ? 'm4a' : 'mp3'
  }
  return null
}

/** Stable identity for duplicate detection and for re-linking files after a reload. */
export function mediaFingerprint(name, size) {
  return `${String(name).toLowerCase()}::${Number(size) || 0}`
}

/** Warns when a photo is smaller than the output frame, which would make it look soft. */
export function isLowResolutionFor(photo, frame) {
  if (!photo?.width || !photo?.height || !frame?.width || !frame?.height) return false
  const scale = Math.max(frame.width / photo.width, frame.height / photo.height)
  return scale > 1.25
}
