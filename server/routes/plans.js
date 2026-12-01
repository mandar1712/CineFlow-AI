import { Router } from 'express'
import { validatePlan } from '../../shared/plan.js'
import { summarizePlan } from '../../shared/director/index.js'
import { HttpError, asyncRoute, badRequest } from '../lib/http.js'

/** Mounted at /api/projects/:projectId/plan — the project's saved editing plan. */
export function planRouter({ repo, director }) {
  const router = Router({ mergeParams: true })

  // Runs a director provider (rule-based by default; 'ai' needs consent: true), validates and saves the result.
  router.post(
    '/generate',
    asyncRoute(async (req, res) => {
      res.json(await director.generate(req.params.projectId, { provider: req.body?.provider, consent: req.body?.consent === true }))
    }),
  )

  // What the AI director would send for this project (shown before the user consents).
  router.get(
    '/ai-preview',
    asyncRoute(async (req, res) => {
      res.json(await director.aiPreview(req.params.projectId))
    }),
  )

  // Returns the saved plan and re-validates it against the current project,
  // because photos or settings may have changed since it was saved.
  router.get(
    '/',
    asyncRoute(async (req, res) => {
      const project = await repo.require(req.params.projectId)
      const plan = await repo.readPlan(project.id)
      // "No plan yet" is a normal state, not an error.
      if (!plan) return res.json({ plan: null, validation: null, planInfo: null })
      res.json({ plan, validation: validatePlan(plan, { project }), planInfo: summarizePlan(plan, project) })
    }),
  )

  router.put(
    '/',
    asyncRoute(async (req, res) => {
      const project = await repo.require(req.params.projectId)
      const plan = req.body?.plan
      if (!plan) throw badRequest('Request body must contain a plan.')
      const validation = validatePlan(plan, { project })
      if (!validation.valid) throw new HttpError(422, 'INVALID_PLAN', 'The editing plan is invalid.', validation.errors)
      const saved = await repo.writePlan(project.id, { ...plan, projectId: project.id, savedAt: Date.now() })
      res.json({ plan: saved, validation, planInfo: summarizePlan(saved, project) })
    }),
  )

  router.delete(
    '/',
    asyncRoute(async (req, res) => {
      await repo.require(req.params.projectId)
      await repo.deletePlan(req.params.projectId)
      res.status(204).end()
    }),
  )

  return router
}

/** Mounted at /api/plans — stateless validation (optionally against a project). */
export function planToolsRouter({ repo }) {
  const router = Router()
  router.post(
    '/validate',
    asyncRoute(async (req, res) => {
      const { plan, projectId } = req.body ?? {}
      const project = projectId ? await repo.require(projectId) : null
      res.json(validatePlan(plan, { project }))
    }),
  )
  return router
}
