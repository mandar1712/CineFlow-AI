// CineFlow AI local backend. Run with `npm run dev` (with the frontend) or `npm start`.

import { rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createApp } from './app.js'
import { loadConfig, loadEnvFile } from './config.js'
import { createAiDirector } from './services/aiDirector.js'
import { createAudioAnalysisService } from './services/audioAnalysis.js'
import { createDirectorService } from './services/director.js'
import { createMediaTools } from './services/ffmpeg.js'
import { createMediaService } from './services/mediaService.js'
import { createProjectRepository } from './services/projectRepository.js'
import { createRenderService } from './render/renderService.js'

loadEnvFile()
const config = loadConfig()
const tools = createMediaTools(config)
process.on('unhandledRejection', (error) => console.error('[cineflow] Unexpected error (the server keeps running):', error))

const repo = createProjectRepository(config.dataDir)
try {
  await repo.init()
  const probe = path.join(config.dataDir, `.write-test-${process.pid}`)
  await writeFile(probe, 'ok')
  await rm(probe, { force: true })
} catch (error) {
  console.error(`[cineflow] The project folder "${config.dataDir}" is not writable: ${error.message}`)
  console.error('[cineflow] Choose another folder with CINEFLOW_DATA_DIR in .env, or check its permissions.')
  process.exit(1)
}
const media = createMediaService({ repo, tools })
const ai = createAiDirector({ config })
const director = createDirectorService({ repo, ai })
const analysis = createAudioAnalysisService({ repo, tools })
const renders = createRenderService({ repo, tools })
await renders.cleanupInterrupted()
const app = createApp({ config, repo, media, tools, director, analysis, renders })

const status = await tools.getStatus()
const describe = (tool) => (tool.available ? `${tool.version}` : `NOT FOUND — ${tool.error}`)

const server = app.listen(config.port, config.host, () => {
  console.log(`[cineflow] API listening on http://${config.host}:${config.port}`)
  console.log(`[cineflow] Project data: ${config.dataDir}`)
  console.log(`[cineflow] FFmpeg:  ${describe(status.ffmpeg)}`)
  console.log(`[cineflow] FFprobe: ${describe(status.ffprobe)}`)
  console.log(`[cineflow] Title font: ${renders.fontFile ?? 'none found (titles will be skipped)'}`)
  const aiStatus = ai.status()
  console.log(`[cineflow] AI director: ${aiStatus.enabled ? `on (${aiStatus.model}; used only when chosen, with consent)` : 'off (optional; the rule-based director needs no key)'}`)
})

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`[cineflow] Port ${config.port} is already in use. Stop the other process or set CINEFLOW_SERVER_PORT in .env.`)
  } else {
    console.error('[cineflow] Server failed to start:', error)
  }
  process.exit(1)
})

// Shutdown: cancel renders (so no FFmpeg process is left running), then stop the server.
// Triggered by Ctrl+C, by the launcher when the app window closes, or when the launcher exits.
let stopping = false
async function shutdown(reason) {
  if (stopping) return
  stopping = true
  console.log(`[cineflow] Stopping (${reason})…`)
  setTimeout(() => process.exit(0), 8000).unref()
  await renders.stopAll().catch(() => {})
  server.close(() => process.exit(0))
  server.closeAllConnections?.()
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => shutdown(signal))
process.on('message', (message) => {
  if (message?.type === 'shutdown') shutdown(message.reason ?? 'requested by the launcher')
})
process.on('disconnect', () => shutdown('the launcher exited'))
