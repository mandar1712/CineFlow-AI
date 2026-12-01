import path from 'node:path'
import { Router } from 'express'
import { readJson, writeJsonAtomic } from '../lib/fsutil.js'
import { asyncRoute, badRequest } from '../lib/http.js'

const MAX_BYTES = 256 * 1024
const MAX_PRESETS = 200

/**
 * Mounted at /api/preferences — the user's settings and saved presets, kept in the project
 * folder so they are the same in the app window and in any browser. The browser normalises
 * them when loading; here they are only checked for shape and size.
 */
export function preferencesRouter({ config }) {
  const router = Router()
  const file = path.join(config.dataDir, 'preferences.json')
  let writing = Promise.resolve()

  router.get(
    '/',
    asyncRoute(async (_req, res) => {
      const stored = await readJson(file).catch(() => null)
      res.json({ preferences: stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : null })
    }),
  )

  router.put(
    '/',
    asyncRoute(async (req, res) => {
      const input = req.body?.preferences
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw badRequest('Request body must contain preferences.')
      const { settings, presets } = input
      if (settings !== undefined && (settings === null || typeof settings !== 'object' || Array.isArray(settings))) throw badRequest('Settings must be an object.')
      if (presets !== undefined && (!Array.isArray(presets) || presets.length > MAX_PRESETS)) throw badRequest(`Presets must be a list of at most ${MAX_PRESETS}.`)
      const saved = { ...(settings !== undefined ? { settings } : {}), ...(presets !== undefined ? { presets } : {}), updatedAt: Date.now() }
      if (Buffer.byteLength(JSON.stringify(saved)) > MAX_BYTES) throw badRequest('Preferences are too large.')
      writing = writing.catch(() => {}).then(() => writeJsonAtomic(file, saved))
      await writing
      res.json({ preferences: saved })
    }),
  )

  return router
}
