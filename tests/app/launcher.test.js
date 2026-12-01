// The desktop launcher's helpers: finding Edge/Chrome, app-window arguments, and the
// filter for extra browser arguments.

import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, it } from 'node:test'
import { appWindowArgs, extraArgs, findAppBrowser } from '../../scripts/appWindow.mjs'

describe('desktop launcher', () => {
  const env = { 'ProgramFiles(x86)': 'C:\\PF86', ProgramFiles: 'C:\\PF', LOCALAPPDATA: 'C:\\Users\\a b\\AppData\\Local' }

  it('prefers Edge, then Chrome, and returns null when neither is installed', () => {
    const edge = path.join('C:\\PF86', 'Microsoft', 'Edge', 'Application', 'msedge.exe')
    const chrome = path.join('C:\\Users\\a b\\AppData\\Local', 'Google', 'Chrome', 'Application', 'chrome.exe')
    assert.equal(findAppBrowser(env, (file) => file === edge || file === chrome), edge)
    assert.equal(findAppBrowser(env, (file) => file === chrome), chrome)
    assert.equal(findAppBrowser(env, () => false), null)
    assert.equal(findAppBrowser({}, () => true), null, 'no install folders known')
  })

  it('opens an app window with its own profile', () => {
    const args = appWindowArgs('http://localhost:5174/', 'C:\\data dir\\.app-window')
    assert.equal(args[0], '--app=http://localhost:5174/')
    assert.ok(args.includes('--user-data-dir=C:\\data dir\\.app-window'), 'a path with spaces stays one argument')
    assert.ok(args.includes('--no-first-run'))
    assert.ok(args.includes('--disable-sync'), 'no browser sign-in or sync prompts in the app window')
  })

  it('accepts only plain --flags as extra arguments', () => {
    assert.deepEqual(extraArgs('--headless=new  --remote-debugging-port=9222 --window-position=-32000,-32000'), ['--headless=new', '--remote-debugging-port=9222', '--window-position=-32000,-32000'])
    assert.deepEqual(extraArgs('calc.exe --x="a b" --y=1&del --z=|evil -single --ok'), ['--ok'])
    assert.deepEqual(extraArgs(undefined), [])
  })
})
