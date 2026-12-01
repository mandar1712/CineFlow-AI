import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises'
import path from 'node:path'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Project and media ids are UUIDs. Anything else is rejected before touching the disk. */
export function isValidId(value) {
  return typeof value === 'string' && UUID.test(value)
}

export const newId = () => randomUUID()

export async function ensureDir(dir) {
  await mkdir(dir, { recursive: true })
}

export async function exists(file) {
  try {
    await stat(file)
    return true
  } catch {
    return false
  }
}

export async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

/** Writes JSON atomically: write a temp file in the same folder, then rename over the target. */
export async function writeJsonAtomic(file, data) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`)
  await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
  try {
    await rename(tmp, file)
  } catch (error) {
    await rm(tmp, { force: true })
    throw error
  }
}

export async function removeQuietly(target) {
  await rm(target, { recursive: true, force: true }).catch(() => {})
}

/** Free and total bytes on the volume holding `dir`, or null when unavailable. */
export async function diskSpace(dir) {
  try {
    const info = await statfs(dir)
    return { free: Number(info.bavail) * Number(info.bsize), total: Number(info.blocks) * Number(info.bsize) }
  } catch {
    return null
  }
}

/** Removes control characters and path separators from a user-supplied file name (used for display only). */
export function sanitizeDisplayName(name) {
  const cleaned = String(name ?? '')
    // eslint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/]/g, '_')
    .trim()
    .slice(0, 200)
  return cleaned || 'untitled'
}

/** Serialises async work per key (e.g. per project) so read-modify-write cycles never interleave. */
export function createKeyedLock() {
  const tails = new Map()
  return function withLock(key, task) {
    const previous = tails.get(key) ?? Promise.resolve()
    const run = previous.then(task, task)
    const tail = run.catch(() => {})
    tails.set(key, tail)
    tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key)
    })
    return run
  }
}

/** A single-slot queue: runs one task at a time (used for FFmpeg jobs on low-memory machines). */
export function createSerialQueue() {
  const lock = createKeyedLock()
  return (task) => lock('queue', task)
}
