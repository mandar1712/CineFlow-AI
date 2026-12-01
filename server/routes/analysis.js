import { Router } from 'express'
import { asyncRoute } from '../lib/http.js'

/** Mounted at /api/projects/:projectId/analysis — music analysis (tempo, beats, energy). */
export function analysisRouter({ analysis }) {
  const router = Router({ mergeParams: true })

  // The current analysis, or { analysis: null, reason } when there is none for this track.
  router.get(
    '/',
    asyncRoute(async (req, res) => {
      res.json(await analysis.get(req.params.projectId))
    }),
  )

  // Runs the analysis (cached per music file unless { force: true }).
  router.post(
    '/',
    asyncRoute(async (req, res) => {
      res.json(await analysis.run(req.params.projectId, { force: req.body?.force === true }))
    }),
  )

  return router
}
