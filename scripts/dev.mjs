// Starts the backend (with auto-restart) and the Vite dev server together.
// Uses only Node built-ins; Ctrl+C stops both.

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const envFile = path.join(root, '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)

const children = []
let stopping = false

function start(label, args) {
  const child = spawn(process.execPath, args, { cwd: root, stdio: 'inherit', env: process.env, windowsHide: true })
  child.on('exit', (code) => {
    if (stopping) return
    console.log(`[dev] ${label} exited with code ${code}. Stopping.`)
    stop(code ?? 1)
  })
  children.push(child)
}

function stop(code = 0) {
  stopping = true
  for (const child of children) if (child.exitCode === null) child.kill()
  setTimeout(() => process.exit(code), 300)
}

process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

start('server', ['--watch-path=server', '--watch-path=shared', 'server/index.js'])
start('vite', [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')])
