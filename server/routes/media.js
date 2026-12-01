import { Router } from 'express'
import { asyncRoute, badRequest } from '../lib/http.js'

const FILE_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' }

/** Mounted at /api/projects/:projectId/media */
export function mediaRouter({ media }) {
  const router = Router({ mergeParams: true })

  // Upload one file as the raw request body:
  //   POST ?kind=photo|music&name=<file name>   Content-Type: application/octet-stream
  router.post(
    '/',
    asyncRoute(async (req, res) => {
      if (!req.is('application/octet-stream')) throw badRequest('Upload the file as application/octet-stream.')
      const { kind, name } = req.query
      if (typeof name !== 'string' || !name) throw badRequest('The file name is required.')
      const result = await media.importUpload({ projectId: req.params.projectId, kind, name, req })
      res.status(result.relinked ? 200 : 201).json(result)
    }),
  )

  router.get(
    '/:mediaId/file',
    asyncRoute(async (req, res) => {
      const { file, type } = await media.resolveFile(req.params.projectId, req.params.mediaId)
      res.type(type)
      res.sendFile(file, { headers: FILE_HEADERS, dotfiles: 'deny' })
    }),
  )

  router.get(
    '/:mediaId/thumb',
    asyncRoute(async (req, res) => {
      const file = await media.resolveThumb(req.params.projectId, req.params.mediaId)
      res.type('image/jpeg')
      res.sendFile(file, { headers: FILE_HEADERS, dotfiles: 'deny' })
    }),
  )

  router.delete(
    '/:mediaId',
    asyncRoute(async (req, res) => {
      const project = await media.removeMedia(req.params.projectId, req.params.mediaId)
      res.json({ project })
    }),
  )

  return router
}
