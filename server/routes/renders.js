import { spawn } from 'node:child_process'
import { Router } from 'express'
import { removeQuietly } from '../lib/fsutil.js'
import { HttpError, asyncRoute, notFound } from '../lib/http.js'

/** Mounted at /api/projects/:projectId — start renders and manage finished exports. */
export function projectRendersRouter({ renders, repo }) {
  const router = Router({ mergeParams: true })

  router.post(
    '/renders',
    asyncRoute(async (req, res) => {
      res.status(202).json({ job: await renders.start(req.params.projectId) })
    }),
  )

  router.get(
    '/renders/latest',
    asyncRoute(async (req, res) => {
      await repo.require(req.params.projectId)
      res.json({ job: renders.latest(req.params.projectId) })
    }),
  )

  // Opens the project's folder in Windows Explorer. Local desktop use only.
  router.post(
    '/reveal',
    asyncRoute(async (req, res) => {
      await repo.require(req.params.projectId)
      if (process.platform !== 'win32') throw new HttpError(501, 'NOT_SUPPORTED', 'Opening the folder is only supported on Windows.')
      const child = spawn('explorer.exe', [repo.paths.dir(req.params.projectId)], { shell: false, detached: true, stdio: 'ignore' })
      child.on('error', () => {})
      child.unref()
      res.status(204).end()
    }),
  )

  // Draft preview of the current plan (same renderer, small frame, fast encoding).
  router.get(
    '/preview',
    asyncRoute(async (req, res) => {
      res.json(await renders.getPreview(req.params.projectId))
    }),
  )

  router.post(
    '/preview',
    asyncRoute(async (req, res) => {
      const result = await renders.startPreview(req.params.projectId)
      res.status(result.job ? 202 : 200).json(result)
    }),
  )

  router.get(
    '/preview/file',
    asyncRoute(async (req, res) => {
      const file = await renders.previewFile(req.params.projectId)
      res.type('video/mp4')
      res.sendFile(file, { headers: { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' }, dotfiles: 'allow' })
    }),
  )

  async function findExport(projectId, exportId) {
    const project = await repo.require(projectId)
    const item = (project.exports ?? []).find((e) => e.id === exportId)
    if (!item) throw notFound('Export')
    return { project, item }
  }

  // Plays (or with ?download=1 downloads) a finished video. Supports range requests.
  router.get(
    '/exports/:exportId/file',
    asyncRoute(async (req, res) => {
      const { project, item } = await findExport(req.params.projectId, req.params.exportId)
      if (item.missing) throw notFound('Export file')
      const file = repo.paths.exportFile(project.id, item.file)
      if (req.query.download === '1') return res.download(file, item.name, { dotfiles: 'deny' })
      res.type('video/mp4')
      res.sendFile(file, { headers: { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' }, dotfiles: 'deny' })
    }),
  )

  router.delete(
    '/exports/:exportId',
    asyncRoute(async (req, res) => {
      const { project, item } = await findExport(req.params.projectId, req.params.exportId)
      const saved = await repo.update(project.id, (current) => ({ ...current, exports: (current.exports ?? []).filter((e) => e.id !== item.id) }))
      if (item.file) await removeQuietly(repo.paths.exportFile(project.id, item.file))
      res.json({ project: saved })
    }),
  )

  // Opens the file's folder with the file selected (Windows Explorer). Local desktop use only.
  router.post(
    '/exports/:exportId/reveal',
    asyncRoute(async (req, res) => {
      const { project, item } = await findExport(req.params.projectId, req.params.exportId)
      if (item.missing) throw notFound('Export file')
      if (process.platform !== 'win32') throw new HttpError(501, 'NOT_SUPPORTED', 'Opening the folder is only supported on Windows. The file path is shown in the app.')
      const file = repo.paths.exportFile(project.id, item.file)
      const child = spawn('explorer.exe', [`/select,${file}`], { shell: false, detached: true, stdio: 'ignore', windowsHide: false })
      child.on('error', () => {})
      child.unref()
      res.status(204).end()
    }),
  )

  return router
}

/** Mounted at /api/renders — job status and cancellation. */
export function rendersRouter({ renders }) {
  const router = Router()
  router.get('/:jobId', (req, res) => res.json({ job: renders.get(req.params.jobId) }))
  router.delete('/:jobId', (req, res) => res.json({ job: renders.cancel(req.params.jobId) }))
  return router
}
