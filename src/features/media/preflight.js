import {
  MEDIA_ERRORS,
  MEDIA_LIMITS,
  detectAudioFormat,
  detectImageFormat,
  isSupportedAudioName,
  isSupportedImageName,
} from '../../../shared/media.js'

/**
 * Cheap checks before uploading: extension, size and file signature. Reading 16 bytes
 * avoids sending obviously wrong files; the server still performs full validation.
 * Returns an error message, or null when the file may be uploaded.
 */
export async function preflight(file, kind) {
  const isPhoto = kind === 'photo'
  if (isPhoto ? !isSupportedImageName(file.name) : !isSupportedAudioName(file.name)) {
    return isPhoto ? MEDIA_ERRORS.UNSUPPORTED_IMAGE : MEDIA_ERRORS.UNSUPPORTED_AUDIO
  }
  if (file.size === 0) return MEDIA_ERRORS.EMPTY_FILE
  if (isPhoto && file.size > MEDIA_LIMITS.maxImageBytes) return MEDIA_ERRORS.IMAGE_TOO_LARGE
  if (!isPhoto && file.size > MEDIA_LIMITS.maxAudioBytes) return MEDIA_ERRORS.AUDIO_TOO_LARGE
  const header = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  if (isPhoto && !detectImageFormat(header)) return MEDIA_ERRORS.NOT_AN_IMAGE
  if (!isPhoto && !detectAudioFormat(header)) return MEDIA_ERRORS.NOT_AUDIO
  return null
}
