// Music analysis jobs: decode with FFmpeg, analyse in a worker thread, cache the
// result next to the project as analysis.json (tied to the music file's hash).

import { Worker } from 'node:worker_threads'
import { ANALYSIS_SAMPLE_RATE, analysisMatchesMusic, summarizeAnalysis } from '../../shared/audio/analyze.js'
import { HttpError } from '../lib/http.js'
import { ToolError } from './ffmpeg.js'

export const MAX_ANALYSIS_SECONDS = 15 * 60

const analysisMatches = (analysis, project) => analysisMatchesMusic(analysis, project?.music)

function runWorker(samples, sampleRate) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../workers/analyzeWorker.js', import.meta.url), {
      workerData: { buffer: samples.buffer, sampleRate },
      transferList: [samples.buffer],
    })
    const timer = setTimeout(() => {
      worker.terminate()
      reject(new HttpError(500, 'ANALYSIS_TIMEOUT', 'Music analysis took too long.'))
    }, 120_000)
    worker.once('message', (message) => {
      clearTimeout(timer)
      worker.terminate()
      if (message.ok) resolve(message.result)
      else reject(new HttpError(500, 'ANALYSIS_FAILED', `Music analysis failed: ${message.message}`))
    })
    worker.once('error', (error) => {
      clearTimeout(timer)
      reject(new HttpError(500, 'ANALYSIS_FAILED', `Music analysis failed: ${error.message}`))
    })
  })
}

export function createAudioAnalysisService({ repo, tools }) {
  const running = new Map() // projectId -> promise (one analysis per project at a time)

  async function get(projectId) {
    const project = await repo.require(projectId)
    const analysis = await repo.readAnalysis(projectId)
    if (!project.music) return { analysis: null, reason: 'NO_MUSIC' }
    return analysisMatches(analysis, project)
      ? { analysis, analysisInfo: summarizeAnalysis(analysis) }
      : { analysis: null, reason: analysis ? 'STALE' : 'NOT_ANALYZED' }
  }

  async function run(projectId, { force = false } = {}) {
    if (running.has(projectId)) return running.get(projectId)
    const job = (async () => {
      const project = await repo.require(projectId)
      const music = project.music
      if (!music) throw new HttpError(409, 'NO_MUSIC', 'Add a music track before analysing it.')
      if (music.missing) throw new HttpError(409, 'MUSIC_MISSING', 'The music file is missing from the project folder. Re-add it first.')
      if (!force) {
        const cached = await repo.readAnalysis(projectId)
        if (analysisMatches(cached, project)) return { analysis: cached, analysisInfo: summarizeAnalysis(cached), cached: true }
      }
      let decoded
      try {
        decoded = await tools.decodePcm(repo.paths.mediaFile(projectId, music.file), { sampleRate: ANALYSIS_SAMPLE_RATE, maxSeconds: MAX_ANALYSIS_SECONDS })
      } catch (error) {
        if (error instanceof ToolError && error.code === 'FFMPEG_UNAVAILABLE') throw new HttpError(503, error.code, error.message)
        throw new HttpError(422, 'DECODE_FAILED', 'The music could not be decoded for analysis.')
      }
      const started = Date.now()
      const result = await runWorker(decoded.samples, ANALYSIS_SAMPLE_RATE)
      const analysis = {
        ...result,
        musicId: music.id,
        musicHash: music.hash,
        truncated: decoded.truncated,
        analyzedAt: Date.now(),
        analysisMs: Date.now() - started,
      }
      await repo.writeAnalysis(projectId, analysis)
      return { analysis, analysisInfo: summarizeAnalysis(analysis), cached: false }
    })()
    running.set(projectId, job)
    try {
      return await job
    } finally {
      running.delete(projectId)
    }
  }

  return { get, run }
}
