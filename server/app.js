import { existsSync } from 'node:fs'
import path from 'node:path'
import express from 'express'
import { HttpError } from './lib/http.js'
import { analysisRouter } from './routes/analysis.js'
import { healthRouter } from './routes/health.js'
import { mediaRouter } from './routes/media.js'
import { planRouter, planToolsRouter } from './routes/plans.js'
import { preferencesRouter } from './routes/preferences.js'
import { projectsRouter } from './routes/projects.js'
import { projectRendersRouter, rendersRouter } from './routes/renders.js'

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Builds the Express app. Dependencies are passed in so tests can use a temporary
 * data folder. The app serves the API and, when `dist/` exists, the built frontend.
 */
export function createApp({ config, repo, media, tools, director, analysis, renders, log = console }) {
  const app = express()
  app.disable('x-powered-by')

  // Only answer requests addressed to this machine (blocks DNS-rebinding attacks).
  app.use((req, res, next) => {
    if (!LOCAL_HOSTNAMES.has(req.hostname)) {
      res.status(403).json({ error: { code: 'FORBIDDEN_HOST', message: 'CineFlow only accepts local requests.' } })
      return
    }
    res.set('X-Content-Type-Options', 'nosniff')
    next()
  })

  // State-changing API calls must carry a custom header. Browsers will not send it
  // cross-origin without a CORS preflight, which this server never approves, so other
  // websites cannot make changes through the local backend.
  app.use('/api', (req, res, next) => {
    if (!SAFE_METHODS.has(req.method) && req.get('x-cineflow-client') !== '1') {
      res.status(403).json({ error: { code: 'MISSING_CLIENT_HEADER', message: 'Requests must come from the CineFlow app.' } })
      return
    }
    next()
  })

  app.use(express.json({ limit: '2mb', type: 'application/json' }))

  app.use('/api/health', healthRouter({ config, tools, director }))
  app.use('/api/preferences', preferencesRouter({ config }))
  app.use('/api/projects', projectsRouter({ repo }))
  app.use('/api/projects/:projectId/media', mediaRouter({ media }))
  app.use('/api/projects/:projectId/plan', planRouter({ repo, director }))
  app.use('/api/projects/:projectId/analysis', analysisRouter({ analysis }))
  if (renders) {
    app.use('/api/projects/:projectId', projectRendersRouter({ renders, repo }))
    app.use('/api/renders', rendersRouter({ renders }))
  }
  app.use('/api/plans', planToolsRouter({ repo }))
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'NOT_FOUND', 'Unknown API endpoint.')))

  // Production: serve the built frontend from the same origin.
  const indexFile = config.distDir ? path.join(config.distDir, 'index.html') : null
  if (indexFile && existsSync(indexFile)) {
    app.use(express.static(config.distDir, { index: false, maxAge: '1h' }))
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(indexFile))
  }

  app.use((error, req, res, _next) => {
    let status = 500
    let body = { code: 'INTERNAL', message: 'Something went wrong on the CineFlow server.' }
    if (error instanceof HttpError) {
      status = error.status
      body = { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) }
    } else if (error?.type === 'entity.parse.failed') {
      status = 400
      body = { code: 'BAD_JSON', message: 'The request body is not valid JSON.' }
    } else if (error?.type === 'entity.too.large') {
      status = 413
      body = { code: 'TOO_LARGE', message: 'The request body is too large.' }
    } else {
      log.error(`[cineflow] ${req.method} ${req.originalUrl} failed:`, error)
    }
    if (res.headersSent) return
    res.status(status).json({ error: body })
  })

  return app
}
