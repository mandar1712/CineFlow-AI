// Media import. Uploads are streamed straight to a temp file (never buffered in
// memory), hashed on the way, checked by content signature and by FFprobe, then
// moved into the project's media folder under a generated name. Existing files
// are never overwritten.

import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { readFile, rename } from 'node:fs/promises'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import {
  AUDIO_FORMATS,
  IMAGE_FORMATS,
  MEDIA_ERRORS,
  MEDIA_LIMITS,
  detectAudioFormat,
  detectImageFormat,
  getExtension,
  isSupportedAudioName,
  isSupportedImageName,
  mediaFingerprint,
} from '../../shared/media.js'
import { diskSpace, ensureDir, exists, newId, removeQuietly, sanitizeDisplayName } from '../lib/fsutil.js'
import { HttpError, notFound } from '../lib/http.js'
import { readJpegSize } from '../lib/jpeg.js'
import { ToolError } from './ffmpeg.js'

const DISK_MARGIN_BYTES = 200 * 1024 * 1024
const IMAGE_CODECS = { jpeg: ['mjpeg', 'jpegls'], png: ['png'], webp: ['webp'] }

const mediaError = (status, code, message) => new HttpError(status, code, message)

function limitAndHash(maxBytes) {
  const hash = createHash('sha256')
  let bytes = 0
  let header = Buffer.alloc(0)
  const stream = new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.length
      if (bytes > maxBytes) {
        callback(mediaError(413, 'TOO_LARGE', 'The file is larger than the allowed size.'))
        return
      }
      if (header.length < 16) header = Buffer.concat([header, chunk.subarray(0, 16 - header.length)])
      hash.update(chunk)
      callback(null, chunk)
    },
  })
  return { stream, result: () => ({ bytes, header: new Uint8Array(header), hash: hash.digest('hex') }) }
}

export function createMediaService({ repo, tools }) {
  async function receive(projectId, req, maxBytes) {
    const declared = Number(req.headers['content-length'])
    if (Number.isFinite(declared) && declared > maxBytes) throw mediaError(413, 'TOO_LARGE', 'The file is larger than the allowed size.')

    const space = await diskSpace(repo.paths.dir(projectId))
    const needed = (Number.isFinite(declared) ? declared : maxBytes) + DISK_MARGIN_BYTES
    if (space && space.free < needed) {
      throw mediaError(507, 'DISK_FULL', 'Not enough free disk space to import this file.')
    }

    const tmpDir = repo.paths.tmpDir(projectId)
    await ensureDir(tmpDir)
    const tmpFile = path.join(tmpDir, `${newId()}.upload`)
    const counter = limitAndHash(maxBytes)
    try {
      await pipeline(req, counter.stream, createWriteStream(tmpFile))
    } catch (error) {
      await removeQuietly(tmpFile)
      if (error instanceof HttpError) throw error
      throw mediaError(400, 'UPLOAD_ABORTED', 'The upload was interrupted.')
    }
    const info = counter.result()
    if (info.bytes === 0) {
      await removeQuietly(tmpFile)
      throw mediaError(422, 'EMPTY_FILE', MEDIA_ERRORS.EMPTY_FILE)
    }
    return { tmpFile, ...info }
  }

  async function probeOrReject(file, message) {
    try {
      return await tools.probe(file)
    } catch (error) {
      if (error instanceof ToolError && error.code === 'FFMPEG_UNAVAILABLE') throw mediaError(503, error.code, error.message)
      throw mediaError(422, 'DECODE_FAILED', message)
    }
  }

  async function importPhoto(project, upload, displayName, extension) {
    const format = detectImageFormat(upload.header)
    if (!format) throw mediaError(415, 'NOT_AN_IMAGE', MEDIA_ERRORS.NOT_AN_IMAGE)

    const image = tools.describeImage(await probeOrReject(upload.tmpFile, MEDIA_ERRORS.DECODE_FAILED))
    if (!image || !IMAGE_CODECS[format].includes(image.codec)) throw mediaError(422, 'DECODE_FAILED', MEDIA_ERRORS.DECODE_FAILED)
    if ((image.width * image.height) / 1_000_000 > MEDIA_LIMITS.maxImageMegapixels) {
      throw mediaError(422, 'TOO_MANY_PIXELS', MEDIA_ERRORS.IMAGE_TOO_MANY_PIXELS)
    }

    // Same content already imported? Re-link if its file went missing, otherwise refuse the duplicate.
    const fingerprint = mediaFingerprint(displayName, upload.bytes)
    const match = project.photos.find(
      (p) => p.hash === upload.hash || (!p.hash && mediaFingerprint(p.name, p.size) === fingerprint),
    )
    if (match && !match.missing) throw mediaError(409, 'DUPLICATE', MEDIA_ERRORS.DUPLICATE)
    if (!match && project.photos.length >= MEDIA_LIMITS.maxPhotosPerProject) {
      throw mediaError(409, 'LIMIT_REACHED', MEDIA_ERRORS.LIMIT_REACHED)
    }

    const id = match?.id ?? newId()
    const file = `${id}.${extension}`
    const thumb = repo.paths.thumbFile(project.id, id)
    await ensureDir(path.dirname(thumb))
    try {
      await tools.thumbnail(upload.tmpFile, thumb, MEDIA_LIMITS.thumbnailEdge)
    } catch (error) {
      if (error instanceof ToolError && error.code === 'FFMPEG_UNAVAILABLE') throw mediaError(503, error.code, error.message)
      throw mediaError(422, 'DECODE_FAILED', MEDIA_ERRORS.DECODE_FAILED)
    }

    // FFprobe reports stored dimensions and may ignore EXIF orientation, while FFmpeg applies
    // it when decoding. The thumbnail therefore shows the displayed orientation: trust it.
    const thumbSize = readJpegSize(await readFile(thumb))
    if (thumbSize && image.width !== image.height && thumbSize.width > thumbSize.height !== image.width > image.height) {
      ;[image.width, image.height] = [image.height, image.width]
    }

    const target = repo.paths.mediaFile(project.id, file)
    await ensureDir(path.dirname(target))
    if (await exists(target)) throw mediaError(409, 'FILE_EXISTS', 'A stored file with this name already exists.')
    await rename(upload.tmpFile, target)

    const photo = {
      id,
      name: displayName,
      size: upload.bytes,
      format: IMAGE_FORMATS[format].label,
      width: image.width,
      height: image.height,
      addedAt: match?.addedAt || Date.now(),
      file,
      hash: upload.hash,
    }
    let saved
    try {
      saved = await repo.update(project.id, (current) => {
        // Re-check under the project lock in case two identical uploads raced.
        if (current.photos.some((p) => p.hash === upload.hash && p.id !== id)) {
          throw mediaError(409, 'DUPLICATE', MEDIA_ERRORS.DUPLICATE)
        }
        const index = current.photos.findIndex((p) => p.id === id)
        const photos = current.photos.slice()
        if (index >= 0) photos[index] = photo
        else photos.push(photo)
        return { ...current, photos, updatedAt: Date.now() }
      })
    } catch (error) {
      if (!match) {
        await removeQuietly(target)
        await removeQuietly(thumb)
      }
      throw error
    }
    return { kind: 'photo', item: saved.photos.find((p) => p.id === id), relinked: Boolean(match), project: saved }
  }

  async function importMusic(project, upload, displayName, extension) {
    const format = detectAudioFormat(upload.header)
    if (!format) throw mediaError(415, 'NOT_AUDIO', MEDIA_ERRORS.NOT_AUDIO)
    const audio = tools.describeAudio(await probeOrReject(upload.tmpFile, MEDIA_ERRORS.AUDIO_UNREADABLE))
    if (!audio || !(audio.duration > 0)) throw mediaError(422, 'DECODE_FAILED', MEDIA_ERRORS.AUDIO_UNREADABLE)

    const previous = project.music
    const relink = previous && (previous.hash === upload.hash || (!previous.hash && mediaFingerprint(previous.name, previous.size) === mediaFingerprint(displayName, upload.bytes)))
    if (relink && !previous.missing) throw mediaError(409, 'DUPLICATE', 'This track is already the project music.')

    const id = relink ? previous.id : newId()
    const file = `${id}.${extension}`
    const target = repo.paths.mediaFile(project.id, file)
    await ensureDir(path.dirname(target))
    if (await exists(target)) throw mediaError(409, 'FILE_EXISTS', 'A stored file with this name already exists.')
    await rename(upload.tmpFile, target)

    const music = {
      id,
      name: displayName,
      size: upload.bytes,
      format: AUDIO_FORMATS[format].label,
      duration: Math.round(audio.duration * 1000) / 1000,
      addedAt: relink ? previous.addedAt : Date.now(),
      file,
      hash: upload.hash,
    }
    const saved = await repo.update(project.id, (current) => ({ ...current, music, updatedAt: Date.now() }))

    // The user explicitly chose to replace the track: remove the old copy from the project folder.
    if (previous && !relink && previous.file) {
      await removeQuietly(repo.paths.mediaFile(project.id, previous.file))
    }
    return { kind: 'music', item: saved.music, relinked: Boolean(relink), replaced: Boolean(previous && !relink), project: saved }
  }

  /** Imports one uploaded file. `kind` is "photo" or "music". */
  async function importUpload({ projectId, kind, name, req }) {
    const project = await repo.require(projectId)
    const displayName = sanitizeDisplayName(name)
    const extension = getExtension(displayName)

    if (kind === 'photo' && !isSupportedImageName(displayName)) throw mediaError(415, 'UNSUPPORTED_IMAGE', MEDIA_ERRORS.UNSUPPORTED_IMAGE)
    if (kind === 'music' && !isSupportedAudioName(displayName)) throw mediaError(415, 'UNSUPPORTED_AUDIO', MEDIA_ERRORS.UNSUPPORTED_AUDIO)
    if (kind !== 'photo' && kind !== 'music') throw mediaError(400, 'BAD_KIND', 'Media kind must be "photo" or "music".')

    const upload = await receive(projectId, req, kind === 'photo' ? MEDIA_LIMITS.maxImageBytes : MEDIA_LIMITS.maxAudioBytes)
    try {
      return kind === 'photo'
        ? await importPhoto(project, upload, displayName, extension)
        : await importMusic(project, upload, displayName, extension)
    } finally {
      await removeQuietly(upload.tmpFile)
    }
  }

  function findMedia(project, mediaId) {
    if (project.music?.id === mediaId) return { kind: 'music', item: project.music }
    const photo = project.photos.find((p) => p.id === mediaId)
    return photo ? { kind: 'photo', item: photo } : null
  }

  async function removeMedia(projectId, mediaId) {
    let removed = null
    const saved = await repo.update(projectId, (current) => {
      const found = findMedia(current, mediaId)
      if (!found) throw notFound('Media')
      removed = found.item
      return found.kind === 'music'
        ? { ...current, music: null, updatedAt: Date.now() }
        : { ...current, photos: current.photos.filter((p) => p.id !== mediaId), updatedAt: Date.now() }
    })
    if (removed?.file) await removeQuietly(repo.paths.mediaFile(projectId, removed.file))
    await removeQuietly(repo.paths.thumbFile(projectId, mediaId))
    return saved
  }

  /** Absolute path and content type for serving an original file. */
  async function resolveFile(projectId, mediaId) {
    const project = await repo.require(projectId)
    const found = findMedia(project, mediaId)
    if (!found || found.item.missing || !found.item.file) throw notFound('Media file')
    const ext = getExtension(found.item.file)
    const type =
      Object.values(IMAGE_FORMATS).find((f) => f.extensions.includes(ext))?.mime ??
      { mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac' }[ext] ??
      'application/octet-stream'
    return { file: repo.paths.mediaFile(projectId, found.item.file), type }
  }

  async function resolveThumb(projectId, mediaId) {
    const project = await repo.require(projectId)
    if (!project.photos.some((p) => p.id === mediaId)) throw notFound('Thumbnail')
    const file = repo.paths.thumbFile(projectId, mediaId)
    if (!(await exists(file))) throw notFound('Thumbnail')
    return file
  }

  return { importUpload, removeMedia, resolveFile, resolveThumb }
}
