import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** Loads `.env` from the project root if present (Node's built-in loader, no dependency). */
export function loadEnvFile() {
  const file = path.join(ROOT_DIR, '.env')
  if (existsSync(file)) process.loadEnvFile(file)
}

function parsePort(value, fallback) {
  const port = Number(value)
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : fallback
}

export function loadConfig(env = process.env) {
  return {
    // Bind to loopback only: the backend must never be reachable from the network.
    host: '127.0.0.1',
    port: parsePort(env.CINEFLOW_SERVER_PORT, 5174),
    dataDir: path.resolve(ROOT_DIR, env.CINEFLOW_DATA_DIR || 'storage'),
    ffmpegPath: env.FFMPEG_PATH || 'ffmpeg',
    ffprobePath: env.FFPROBE_PATH || 'ffprobe',
    distDir: path.join(ROOT_DIR, 'dist'),
    ai: loadAiConfig(env),
  }
}

export const DEFAULT_AI_MODEL = 'claude-opus-5-5'
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

/**
 * Optional AI director. Off unless AI_PROVIDER=anthropic and ANTHROPIC_API_KEY are set.
 * The key is read here, on the server, and is never sent to the browser.
 */
export function loadAiConfig(env = process.env) {
  const provider = String(env.AI_PROVIDER ?? '').trim().toLowerCase()
  const timeout = Number(env.AI_TIMEOUT_MS)
  const effort = String(env.AI_EFFORT || 'medium').trim().toLowerCase()
  return {
    provider: provider === 'anthropic' ? 'anthropic' : null,
    apiKey: String(env.ANTHROPIC_API_KEY ?? '').trim(),
    model: String(env.AI_MODEL ?? '').trim() || DEFAULT_AI_MODEL,
    baseUrl: String(env.AI_BASE_URL ?? '').trim() || null,
    effort: EFFORTS.includes(effort) ? effort : null, // "default" leaves it to the model
    timeoutMs: Number.isFinite(timeout) && timeout >= 5000 ? Math.min(timeout, 600_000) : 120_000,
    maxRetries: 2,
  }
}
