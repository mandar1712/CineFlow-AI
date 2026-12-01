import os from 'node:os'
import { Router } from 'express'
import { diskSpace } from '../lib/fsutil.js'
import { asyncRoute } from '../lib/http.js'

/** GET /api/health[?refresh=1] — backend, FFmpeg/FFprobe, disk and director status. */
export function healthRouter({ config, tools, director }) {
  const router = Router()
  router.get(
    '/',
    asyncRoute(async (req, res) => {
      const status = await tools.getStatus({ refresh: req.query.refresh === '1' })
      res.json({
        ok: true,
        dataDir: config.dataDir,
        ffmpeg: status.ffmpeg,
        ffprobe: status.ffprobe,
        disk: await diskSpace(config.dataDir),
        memory: { total: os.totalmem(), free: os.freemem() },
        platform: process.platform,
        maxConcurrentJobs: 1,
        // Whether the optional AI director is set up (never the key itself).
        directors: director?.listProviders() ?? [],
      })
    }),
  )
  return router
}
