import { uploadMedia } from '../../services/projectsStore.js'
import { preflight } from './preflight.js'

/**
 * Uploads photos one at a time so the server decodes a single image at once.
 * The server rejects duplicates and re-links files whose stored copy went missing.
 * Returns { added, relinked, errors: [{ name, message }] }.
 */
export async function importPhotos(projectId, files, onProgress) {
  const result = { added: 0, relinked: 0, errors: [] }
  const list = Array.from(files)

  for (let index = 0; index < list.length; index += 1) {
    const file = list[index]
    onProgress?.({ done: index, total: list.length, current: file.name })

    const problem = await preflight(file, 'photo')
    if (problem) {
      result.errors.push({ name: file.name, message: problem })
      continue
    }
    try {
      const response = await uploadMedia(projectId, 'photo', file)
      if (response.relinked) result.relinked += 1
      else result.added += 1
    } catch (error) {
      result.errors.push({ name: file.name, message: error.message })
      if (error.code === 'OFFLINE' || error.code === 'FFMPEG_UNAVAILABLE' || error.code === 'DISK_FULL') {
        // Nothing else will succeed; report the rest instead of retrying each one.
        for (const rest of list.slice(index + 1)) result.errors.push({ name: rest.name, message: 'Not uploaded (stopped after the error above).' })
        break
      }
    }
  }

  onProgress?.({ done: list.length, total: list.length, current: null })
  return result
}
