// Creates a "CineFlow AI" shortcut (Windows .lnk) with the CineFlow icon.
//
//   npm run shortcut                     on your Desktop
//   npm run shortcut -- --dir "<folder>" in another folder (e.g. a Start menu folder)
//
// The shortcut runs CineFlow.cmd with its console window minimised; CineFlow opens in its
// own app window. Paths are passed to PowerShell as environment variables, never pasted
// into the script text, so names with spaces or quotes are handled safely.

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SHORTCUT_NAME = 'CineFlow AI.lnk'

const PS_SCRIPT = `
$ErrorActionPreference = 'Stop'
$dir = $env:CF_DIR
if (-not $dir) { $dir = [Environment]::GetFolderPath('Desktop') }
if (-not (Test-Path -LiteralPath $dir -PathType Container)) { throw "Folder not found: $dir" }
$lnk = Join-Path -Path $dir -ChildPath $env:CF_NAME
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($lnk)
$shortcut.TargetPath = $env:CF_TARGET
$shortcut.WorkingDirectory = $env:CF_WORKDIR
$shortcut.IconLocation = $env:CF_ICON + ',0'
$shortcut.WindowStyle = 7
$shortcut.Description = 'CineFlow AI - photo-to-video studio'
$shortcut.Save()
Write-Output $lnk
`

export function createShortcut({ dir = null } = {}) {
  if (process.platform !== 'win32') throw new Error('Shortcuts can only be created on Windows.')
  const target = path.join(root, 'CineFlow.cmd')
  const icon = path.join(root, 'assets', 'cineflow.ico')
  for (const file of [target, icon]) if (!existsSync(file)) throw new Error(`Missing ${file}`)
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_SCRIPT], {
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, CF_DIR: dir ? path.resolve(dir) : '', CF_NAME: SHORTCUT_NAME, CF_TARGET: target, CF_WORKDIR: root, CF_ICON: icon },
  })
  if (result.status !== 0) throw new Error((result.stderr || result.stdout || 'PowerShell failed').trim().split('\n')[0])
  return result.stdout.trim()
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--dir')
  const dir = at >= 0 ? process.argv[at + 1] : null
  if (at >= 0 && !dir) {
    console.error('Usage: npm run shortcut -- --dir "<folder>"')
    process.exit(1)
  }
  try {
    console.log(`Created ${createShortcut({ dir })}`)
  } catch (error) {
    console.error(`Could not create the shortcut: ${error.message}`)
    process.exit(1)
  }
}
