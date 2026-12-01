// Render jobs: turn a project's saved editing plan into an MP4 with FFmpeg.
//
// - One render runs at a time (8 GB machines); further requests wait in a queue.
// - Work happens in <project>/renders/.job-<id>/ and FFmpeg runs with that folder as its
//   working directory, so the filter graphs only contain plain generated file names.
// - Progress comes from FFmpeg's -progress output (frames done / frames to do).
// - Cancelling kills FFmpeg and removes the job folder. The finished file is moved into
//   renders/ under a new, unique name; existing files are never overwritten.

import { spawn } from 'node:child_process'
import { copyFile, readdir, rename, stat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { validatePlan } from '../../shared/plan.js'
import {
  ENCODE,
  FONT_FILE_NAME,
  PREVIEW_ENCODE,
  chunkArgs,
  chunkGraph,
  chunkTimeline,
  finalArgs,
  finalGraph,
  frameTimeline,
  parseProgressFrame,
  previewKey,
  previewPlan,
} from '../../shared/render/graph.js'
import { diskSpace, ensureDir, exists, isValidId, newId, readJson, removeQuietly, writeJsonAtomic } from '../lib/fsutil.js'
import { HttpError, notFound } from '../lib/http.js'
import { findTitleFont } from './fonts.js'

const BYTES_PER_FRAME_ESTIMATE = 0.15 * 1024 * 1024 // intermediates + final, generous
const DISK_MARGIN = 300 * 1024 * 1024
const KEEP_FINISHED_JOBS = 50
const LOW_MEMORY_BYTES = 1.2 * 1024 * 1024 * 1024
const PREVIEW_DIR = '.preview'

class Cancelled extends Error {}

/** "Goa Trip 2026" → "Goa Trip 2026 - 2026-11-30 19-04-05.mp4" (safe characters only). */
export function exportFileName(projectName, date = new Date()) {
  const safe = String(projectName ?? '')
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9 _-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || 'CineFlow video'
  const pad = (n) => String(n).padStart(2, '0')
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`
  return `${safe} - ${stamp}.mp4`
}

export function createRenderService({ repo, tools, log = console, fontFile = findTitleFont() }) {
  const jobs = new Map()
  const queue = []
  let active = null // { job, child, cancelled }

  const publicJob = (job) => {
    const { internal: _internal, ...rest } = job
    return { ...rest, queuePosition: job.status === 'queued' ? queue.indexOf(job.id) + 1 : 0 }
  }

  function update(job, patch) {
    Object.assign(job, patch, { updatedAt: Date.now() })
  }

  /** Validates that the project has a renderable plan; returns { project, plan }. */
  async function loadRenderable(projectId) {
    const project = await repo.require(projectId)
    const plan = await repo.readPlan(projectId)
    if (!plan) throw new HttpError(409, 'NO_PLAN', 'Generate an editing plan (Step 8) before rendering.')
    const validation = validatePlan(plan, { project })
    if (!validation.valid) throw new HttpError(422, 'INVALID_PLAN', `The editing plan no longer matches the project: ${validation.errors[0].message} Regenerate it in Step 8.`, validation.errors)
    const photos = new Map(project.photos.map((p) => [p.id, p]))
    const missing = [...new Set(plan.clips.map((c) => c.photoId))].filter((id) => photos.get(id)?.missing)
    if (missing.length) throw new HttpError(409, 'MEDIA_MISSING', `${missing.length} photo(s) used by the plan are missing from the project folder. Re-add them in Step 2.`)
    if (plan.audio.musicId && project.music?.missing) throw new HttpError(409, 'MEDIA_MISSING', 'The music file is missing from the project folder. Re-add it in Step 3.')
    return { project, plan }
  }

  async function start(projectId, { kind = 'export' } = {}) {
    if (!isValidId(projectId)) throw notFound('Project')
    const existing = [...jobs.values()].find((j) => j.projectId === projectId && j.kind === kind && (j.status === 'queued' || j.status === 'running'))
    if (existing) return publicJob(existing)
    const { plan } = await loadRenderable(projectId)
    const status = await tools.getStatus()
    if (!status.ffmpeg.available) throw new HttpError(503, 'FFMPEG_UNAVAILABLE', 'FFmpeg was not found, so videos cannot be rendered. Check Settings → System.')

    const job = {
      id: newId(),
      projectId,
      kind,
      status: 'queued',
      stage: 'Waiting for another render to finish',
      progress: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      startedAt: null,
      finishedAt: null,
      error: null,
      warnings: [],
      export: null,
      output: { width: plan.output.width, height: plan.output.height, fps: plan.output.fps, duration: plan.output.duration, clips: plan.clips.length },
    }
    jobs.set(job.id, job)
    queue.push(job.id)
    prune()
    pump()
    return publicJob(job)
  }

  function prune() {
    const finished = [...jobs.values()].filter((j) => !['queued', 'running'].includes(j.status)).sort((a, b) => a.updatedAt - b.updatedAt)
    while (finished.length > KEEP_FINISHED_JOBS) jobs.delete(finished.shift().id)
  }

  function pump() {
    if (active || queue.length === 0) return
    const job = jobs.get(queue.shift())
    if (!job) return pump()
    active = { job, child: null, cancelled: false }
    run(active).finally(() => {
      active = null
      pump()
    })
  }

  /** Runs FFmpeg in `cwd`, reporting frames as they complete. Drains output continuously. */
  function runFfmpeg(context, args, cwd, onFrame) {
    return new Promise((resolve, reject) => {
      if (context.cancelled) return reject(new Cancelled())
      const child = spawn(tools.ffmpegPath, args, { cwd, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      context.child = child
      // Keep the computer responsive while rendering (Windows: "Below normal" priority).
      try {
        if (child.pid) os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL)
      } catch {
        // Not permitted on some systems; rendering still works at normal priority.
      }
      let pending = ''
      let stderr = ''
      child.stdout.on('data', (chunk) => {
        pending += chunk.toString('utf8')
        const cut = pending.lastIndexOf('\n')
        if (cut === -1) return
        const frame = parseProgressFrame(pending.slice(0, cut))
        pending = pending.slice(cut + 1)
        if (frame != null) onFrame(frame)
      })
      child.stderr.on('data', (chunk) => {
        stderr = (stderr + chunk.toString('utf8')).slice(-6000)
      })
      child.on('error', (error) => reject(new HttpError(503, 'FFMPEG_UNAVAILABLE', `FFmpeg could not be started: ${error.message}`)))
      child.on('close', (code) => {
        context.child = null
        if (context.cancelled) return reject(new Cancelled())
        if (code === 0) return resolve()
        log.error?.(`[cineflow] FFmpeg exited with ${code}:\n${stderr}`)
        const first = stderr.split('\n').map((l) => l.trim()).find(Boolean) ?? `exit code ${code}`
        reject(new HttpError(500, 'RENDER_FAILED', `FFmpeg failed while rendering: ${first}`))
      })
    })
  }

  async function run(context) {
    const { job } = context
    const workDir = path.join(repo.paths.rendersDir(job.projectId), `.job-${job.id}`)
    const started = Date.now()
    update(job, { status: 'running', stage: 'Preparing', startedAt: started })
    try {
      const loaded = await loadRenderable(job.projectId)
      const { project } = loaded
      const isPreview = job.kind === 'preview'
      const plan = isPreview ? previewPlan(loaded.plan) : loaded.plan
      const encode = isPreview ? PREVIEW_ENCODE : ENCODE
      const key = isPreview ? previewKey(loaded.plan, project) : null
      if (os.freemem() < LOW_MEMORY_BYTES) job.warnings.push('Less than 1.2 GB of memory was free when rendering started; close other programs if it is slow.')
      const timeline = frameTimeline(plan)
      const chunks = chunkTimeline(timeline)

      const space = await diskSpace(repo.paths.dir(job.projectId))
      const needed = timeline.total * BYTES_PER_FRAME_ESTIMATE + DISK_MARGIN
      if (space && space.free < needed) throw new HttpError(507, 'DISK_FULL', `Not enough free disk space to render (about ${Math.ceil(needed / 1024 / 1024)} MB needed).`)

      await ensureDir(workDir)
      const photos = new Map(project.photos.map((p) => [p.id, p]))
      const photoPath = (id) => repo.paths.mediaFile(project.id, photos.get(id).file)

      // Titles: text goes into files, the font is copied in, so nothing needs escaping.
      let textFiles = []
      if (plan.overlays.length) {
        if (tools.hasFilter && !(await tools.hasFilter('drawtext'))) {
          job.warnings.push('This FFmpeg build cannot draw text (it has no drawtext filter), so titles were left out. Install a full FFmpeg build to render titles.')
        } else if (fontFile) {
          await copyFile(fontFile, path.join(workDir, FONT_FILE_NAME))
          textFiles = await Promise.all(
            plan.overlays.map(async (overlay, i) => {
              const name = `title-${i}.txt`
              await writeFile(path.join(workDir, name), overlay.text, 'utf8')
              return name
            }),
          )
        } else {
          job.warnings.push('No title font was found on this computer, so text overlays were left out.')
        }
      }

      const totalWork = chunks.reduce((sum, c) => sum + c.frames, 0) + timeline.total
      let done = 0
      const report = (frames) => update(job, { progress: Math.min(0.99, (done + frames) / totalWork) })

      const chunkFiles = []
      for (const chunk of chunks) {
        const first = chunk.items[0].index + 1
        const last = chunk.items[chunk.items.length - 1].index + 1
        update(job, { stage: `${isPreview ? 'Preview: clips' : 'Rendering clips'} ${first}–${last} of ${plan.clips.length} (motion and transitions)` })
        const graphFile = `chunk-${chunk.index}.txt`
        await writeFile(path.join(workDir, graphFile), chunkGraph(timeline, chunk, plan.output), 'utf8')
        const output = `chunk-${chunk.index}.mp4`
        await runFfmpeg(context, chunkArgs(chunk.items.map((item) => photoPath(item.clip.photoId)), graphFile, output, timeline.fps, encode), workDir, report)
        done += chunk.frames
        chunkFiles.push(output)
      }

      update(job, { stage: plan.audio.musicId ? 'Adding music, titles and fades, encoding the MP4' : 'Adding titles and fades, encoding the MP4' })
      const musicPath = plan.audio.musicId && project.music ? repo.paths.mediaFile(project.id, project.music.file) : null
      await writeFile(path.join(workDir, 'final.txt'), finalGraph(plan, timeline, chunks, { textFiles, hasMusic: Boolean(musicPath) }), 'utf8')
      await runFfmpeg(context, finalArgs(chunkFiles, musicPath, 'final.txt', 'output.mp4', { fps: timeline.fps, duration: plan.output.duration }, encode), workDir, report)

      update(job, { stage: 'Checking the video' })
      const probe = await tools.probe(path.join(workDir, 'output.mp4'))
      const video = probe.streams.find((s) => s.codec_type === 'video')
      const duration = Number(probe.format?.duration)
      if (!video || !(Math.abs(duration - plan.output.duration) < 0.2)) {
        throw new HttpError(500, 'RENDER_FAILED', `The rendered file does not look right (duration ${duration}s instead of ${plan.output.duration}s).`)
      }

      if (isPreview) {
        const previewDir = path.join(repo.paths.rendersDir(project.id), PREVIEW_DIR)
        await ensureDir(previewDir)
        const file = `preview-${key}.mp4`
        await rename(path.join(workDir, 'output.mp4'), path.join(previewDir, file))
        for (const old of await readdir(previewDir)) if (old !== file && old !== 'preview.json') await removeQuietly(path.join(previewDir, old))
        const meta = { key, file, createdAt: Date.now(), width: video.width, height: video.height, duration: Math.round(duration * 1000) / 1000, renderSeconds: Math.round((Date.now() - started) / 100) / 10 }
        await writeJsonAtomic(path.join(previewDir, 'preview.json'), meta)
        update(job, { status: 'done', stage: 'Preview ready', progress: 1, finishedAt: Date.now(), preview: meta })
        return
      }

      // Move into renders/ under a unique name.
      const rendersDir = repo.paths.rendersDir(project.id)
      let name = exportFileName(project.name)
      for (let n = 2; await exists(path.join(rendersDir, name)); n += 1) name = name.replace(/( \(\d+\))?\.mp4$/, ` (${n}).mp4`)
      await rename(path.join(workDir, 'output.mp4'), repo.paths.exportFile(project.id, name))
      const size = (await stat(repo.paths.exportFile(project.id, name))).size
      const record = {
        id: newId(),
        name,
        file: name,
        createdAt: Date.now(),
        size,
        duration: Math.round(duration * 1000) / 1000,
        width: video.width,
        height: video.height,
        fps: timeline.fps,
        clipCount: plan.clips.length,
        renderSeconds: Math.round((Date.now() - started) / 100) / 10,
      }
      await repo.update(project.id, (current) => ({ ...current, exports: [record, ...(current.exports ?? [])] }))
      update(job, { status: 'done', stage: 'Finished', progress: 1, finishedAt: Date.now(), export: record, path: repo.paths.exportFile(project.id, name) })
    } catch (error) {
      if (error instanceof Cancelled || context.cancelled) {
        update(job, { status: 'cancelled', stage: 'Cancelled', finishedAt: Date.now() })
      } else {
        if (!(error instanceof HttpError)) log.error?.('[cineflow] render failed:', error)
        update(job, { status: 'failed', stage: 'Failed', finishedAt: Date.now(), error: { code: error.code ?? 'RENDER_FAILED', message: error.message } })
      }
    } finally {
      await removeQuietly(workDir)
    }
  }

  function get(jobId) {
    const job = jobs.get(jobId)
    if (!job) throw notFound('Render job')
    return publicJob(job)
  }

  /** The newest job for a project (running, queued or most recently finished), or null. */
  function latest(projectId, kind = 'export') {
    const list = [...jobs.values()].filter((j) => j.projectId === projectId && j.kind === kind).sort((a, b) => b.createdAt - a.createdAt)
    return list.length ? publicJob(list[0]) : null
  }

  function cancel(jobId) {
    const job = jobs.get(jobId)
    if (!job) throw notFound('Render job')
    if (job.status === 'queued') {
      queue.splice(queue.indexOf(job.id), 1)
      update(job, { status: 'cancelled', stage: 'Cancelled', finishedAt: Date.now() })
    } else if (job.status === 'running' && active?.job === job) {
      active.cancelled = true
      update(job, { stage: 'Cancelling…' })
      active.child?.kill('SIGKILL') // immediate: the output is discarded anyway (SIGTERM makes FFmpeg flush first)
    }
    return publicJob(job)
  }

  /** Removes work folders left behind by renders interrupted when the server stopped. */
  async function cleanupInterrupted() {
    const projectsDir = path.dirname(repo.paths.dir('00000000-0000-0000-0000-000000000000'))
    const entries = await readdir(projectsDir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory() || !isValidId(entry.name)) continue
      const rendersDir = repo.paths.rendersDir(entry.name)
      const items = await readdir(rendersDir, { withFileTypes: true }).catch(() => [])
      for (const item of items) if (item.isDirectory() && item.name.startsWith('.job-')) await removeQuietly(path.join(rendersDir, item.name))
    }
  }

  /**
   * The project's preview: { preview, current, job }. `current` is true when the stored preview
   * was rendered from exactly the current plan and media.
   */
  async function getPreview(projectId) {
    const project = await repo.require(projectId)
    const plan = await repo.readPlan(projectId)
    const dir = path.join(repo.paths.rendersDir(projectId), PREVIEW_DIR)
    const meta = await readJson(path.join(dir, 'preview.json')).catch(() => null)
    const available = meta && /^preview-[a-z0-9]+\.mp4$/.test(meta.file) && (await exists(path.join(dir, meta.file)))
    const key = plan ? previewKey(plan, project) : null
    return { preview: available ? meta : null, current: Boolean(available && key && meta.key === key), job: latest(projectId, 'preview') }
  }

  /** Starts a preview render unless the stored preview is already current. */
  async function startPreview(projectId) {
    const state = await getPreview(projectId)
    if (state.current) return { preview: state.preview, job: null }
    return { preview: state.preview, job: await start(projectId, { kind: 'preview' }) }
  }

  async function previewFile(projectId) {
    const { preview } = await getPreview(projectId)
    if (!preview) throw notFound('Preview')
    return path.join(repo.paths.rendersDir(projectId), PREVIEW_DIR, preview.file)
  }

  /** Waits for the active render (tests and shutdown). */
  async function idle() {
    while (active || queue.length) await new Promise((r) => setTimeout(r, 50))
  }

  /** Cancels queued and running renders and waits (briefly) for FFmpeg to exit. Used at shutdown. */
  async function stopAll({ timeoutMs = 5000 } = {}) {
    for (const id of [...queue]) cancel(id)
    if (active) cancel(active.job.id)
    const deadline = Date.now() + timeoutMs
    while (active && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50))
  }

  return { start, get, latest, cancel, cleanupInterrupted, idle, stopAll, fontFile, getPreview, startPreview, previewFile }
}
