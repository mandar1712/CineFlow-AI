// Opening CineFlow in its own app window (no tabs or address bar) using Microsoft Edge,
// which every Windows 10/11 PC has, or Google Chrome. A separate browser profile keeps the
// window independent of the user's normal browsing, so closing it can stop CineFlow.

import { existsSync } from 'node:fs'
import path from 'node:path'

/** Path of Edge or Chrome, or null when neither is installed. */
export function findAppBrowser(env = process.env, exists = existsSync) {
  // Windows install locations; on other systems these variables are not set and the default browser is used.
  const roots = [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter(Boolean)
  const candidates = [
    ...roots.map((root) => path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
    ...roots.map((root) => path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')),
  ]
  return candidates.find((file) => exists(file)) ?? null
}

/** Arguments for an app window. Each is a separate argument (no shell, so paths with spaces are safe). */
export function appWindowArgs(url, profileDir, extra = []) {
  return [
    `--app=${url}`,
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--disable-features=Translate',
    '--window-size=1440,920',
    ...extra,
  ]
}

/** Extra browser arguments from CINEFLOW_APP_BROWSER_ARGS (advanced use and automated tests). */
export function extraArgs(value) {
  return String(value ?? '')
    .split(/\s+/)
    .filter((arg) => /^--[a-z0-9-]+(=[^\s"'`&|<>^%]*)?$/i.test(arg))
}
