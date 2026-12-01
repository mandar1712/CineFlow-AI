// Starts CineFlow AI as a local desktop app: builds the interface if needed, starts the
// server, and opens CineFlow in its own app window (Edge or Chrome, no tabs or address bar).
// Closing that window stops CineFlow. Ctrl+C in the console window also stops it.
//
//   npm run app                use the existing build (builds once if missing)
//   npm run app -- --build     rebuild the interface first
//   npm run app -- --browser   open in the default browser instead of an app window
//                              (then stop CineFlow with Ctrl+C)
// Environment: CINEFLOW_NO_BROWSER=1 opens nothing (server only).

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadConfig, loadEnvFile } from '../server/config.js'
import { appWindowArgs, extraArgs, findAppBrowser } from './appWindow.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
loadEnvFile()
const config = loadConfig()
const url = `http://localhost:${config.port}/`
const log = (message) => console.log(`[cineflow] ${message}`)

function run(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, stdio: 'inherit', windowsHide: true })
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`exit code ${code}`))))
  })
}

function openDefaultBrowser(target) {
  const [command, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '', target]] : process.platform === 'darwin' ? ['open', [target]] : ['xdg-open', [target]]
  const child = spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true })
  child.on('error', () => log(`Open ${target} in your browser.`))
  child.unref()
}

if (process.argv.includes('--build') || !existsSync(path.join(root, 'dist', 'index.html'))) {
  log('Building the interface…')
  await run([path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'])
}

// The server gets an IPC channel so it can be asked to stop cleanly (it cancels any render
// first, so no FFmpeg process is left behind) and stops by itself if this launcher exits.
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env: process.env, windowsHide: true })
server.on('exit', (code) => process.exit(code ?? 0))
function stopServer(reason) {
  if (server.connected) server.send({ type: 'shutdown', reason })
  else server.kill()
  setTimeout(() => server.kill(), 10_000).unref()
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stopServer(signal))

function openAppWindow() {
  const browser = findAppBrowser()
  if (!browser) {
    log('Microsoft Edge or Google Chrome was not found, so CineFlow opens in your default browser. Press Ctrl+C here to stop it.')
    openDefaultBrowser(url)
    return
  }
  const profile = path.join(config.dataDir, '.app-window')
  const launchedAt = Date.now()
  const appWindow = spawn(browser, appWindowArgs(url, profile, extraArgs(process.env.CINEFLOW_APP_BROWSER_ARGS)), { stdio: 'ignore', windowsHide: false })
  log(`Opened the CineFlow window (${path.basename(browser)}, pid ${appWindow.pid}). Closing it stops CineFlow.`)
  appWindow.on('error', (error) => {
    log(`Could not open the app window (${error.message}); opening your default browser instead.`)
    openDefaultBrowser(url)
  })
  appWindow.on('exit', () => {
    if (Date.now() - launchedAt < 3000) {
      // The browser handed the window to an instance that was already running (or could not
      // start). CineFlow keeps running; stop it with Ctrl+C.
      log('The app window was handed to a browser that was already open. CineFlow keeps running; press Ctrl+C here to stop it.')
      return
    }
    log('The CineFlow window was closed.')
    stopServer('the app window was closed')
  })
}

for (let i = 0; i < 100; i += 1) {
  try {
    if ((await fetch(`${url}api/health`)).ok) {
      log(`CineFlow AI is running at ${url}`)
      if (process.env.CINEFLOW_NO_BROWSER) log('Not opening a window (CINEFLOW_NO_BROWSER is set). Press Ctrl+C to stop.')
      else if (process.argv.includes('--browser')) {
        log('Opening your default browser. Press Ctrl+C here to stop CineFlow.')
        openDefaultBrowser(url)
      } else openAppWindow()
      break
    }
  } catch {
    // not ready yet
  }
  await new Promise((r) => setTimeout(r, 200))
}
