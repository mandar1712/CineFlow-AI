// Runs music analysis off the main thread so the server stays responsive.
import { parentPort, workerData } from 'node:worker_threads'
import { analyzeAudio } from '../../shared/audio/analyze.js'

try {
  const samples = new Float32Array(workerData.buffer)
  parentPort.postMessage({ ok: true, result: analyzeAudio(samples, workerData.sampleRate) })
} catch (error) {
  parentPort.postMessage({ ok: false, message: error?.message ?? String(error) })
}
