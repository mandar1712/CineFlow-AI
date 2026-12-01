import { Router } from 'express'
import { normalizeProject, validateProjectName } from '../../shared/project.js'
import { isValidId, newId } from '../lib/fsutil.js'
import { asyncRoute, badRequest } from '../lib/http.js'

/** Media records sent by a client never carry server-owned fields (stored file name, hash). */
function clientMedia(item) {
  if (!item || !isValidId(item.id)) return null
  const { file: _file, hash: _hash, missing: _missing, ...rest } = item
  return rest
}

/**
 * Applies a client's edits to the stored project. Only user-editable fields are taken
 * from the client. Photos and music are owned by the server: the client may reorder
 * photos, but cannot add, remove or alter them here (that happens via the media API).
 * Photos the client did not mention (e.g. uploaded while this save was in flight) are kept.
 */
export function applyClientEdits(current, input) {
  const byId = new Map(current.photos.map((photo) => [photo.id, photo]))
  const photos = []
  for (const item of Array.isArray(input.photos) ? input.photos : []) {
    const photo = byId.get(item?.id)
    if (photo) {
      photos.push(photo)
      byId.delete(item.id)
    }
  }
  photos.push(...byId.values())

  return {
    ...current,
    name: input.name,
    description: input.description,
    currentStep: input.currentStep,
    templateId: input.templateId,
    output: input.output,
    director: input.director,
    photos,
    updatedAt: Number(input.updatedAt) || Date.now(),
  }
}

function readProjectBody(req) {
  const input = req.body?.project
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw badRequest('Request body must contain a project object.')
  const nameError = validateProjectName(input.name)
  if (nameError) throw badRequest(nameError)
  return input
}

export function projectsRouter({ repo }) {
  const router = Router()

  router.get(
    '/',
    asyncRoute(async (_req, res) => {
      res.json({ projects: await repo.list() })
    }),
  )

  // Creates a project. Also used to import projects saved in browser storage by Phase 1;
  // their media records are kept (shown as missing) so files can be re-linked by re-adding them.
  router.post(
    '/',
    asyncRoute(async (req, res) => {
      const input = readProjectBody(req)
      if (!isValidId(input.id)) throw badRequest('Project id must be a UUID.')
      const now = Date.now()
      const project = normalizeProject({
        ...input,
        createdAt: Number(input.createdAt) || now,
        updatedAt: Number(input.updatedAt) || now,
        photos: (Array.isArray(input.photos) ? input.photos : []).map(clientMedia).filter(Boolean),
        music: clientMedia(input.music),
        exports: [],
      })
      res.status(201).json({ project: await repo.create(project) })
    }),
  )

  router.get(
    '/:projectId',
    asyncRoute(async (req, res) => {
      res.json({ project: await repo.require(req.params.projectId) })
    }),
  )

  router.put(
    '/:projectId',
    asyncRoute(async (req, res) => {
      const input = readProjectBody(req)
      if (input.id && input.id !== req.params.projectId) throw badRequest('Project id does not match the URL.')
      const project = await repo.update(req.params.projectId, (current) => applyClientEdits(current, input))
      res.json({ project })
    }),
  )

  router.delete(
    '/:projectId',
    asyncRoute(async (req, res) => {
      await repo.remove(req.params.projectId)
      res.status(204).end()
    }),
  )

  router.post(
    '/:projectId/duplicate',
    asyncRoute(async (req, res) => {
      const project = await repo.duplicate(req.params.projectId, { id: newId(), now: Date.now() })
      res.status(201).json({ project })
    }),
  )

  return router
}
