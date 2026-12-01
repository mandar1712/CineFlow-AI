import { useState } from 'react'
import { useDialogs, useToast } from '../components/feedbackContext.js'
import Icon from '../components/Icon.jsx'
import SegmentedControl from '../components/SegmentedControl.jsx'
import StyleFields from '../features/director/StyleFields.jsx'
import { OutputFields } from '../features/export/OutputStep.jsx'
import { useStore } from '../hooks/useStore.js'
import { getStorageUsage } from '../services/persistentStore.js'
import { presetsStore } from '../services/presetsStore.js'
import { deleteAllProjects, projectsStore } from '../services/projectsStore.js'
import { refreshHealth, serverStore } from '../services/serverStore.js'
import {
  setAiConsent,
  setDirectorProvider,
  setReduceMotion,
  settingsStore,
  updateDefaultDirector,
  updateDefaultOutput,
} from '../services/settingsStore.js'
import { formatBytes, pluralize } from '../utils/format.js'

const LOW_DISK_BYTES = 2 * 1024 * 1024 * 1024

function ToolBadge({ tool }) {
  if (!tool) return <span className="badge">Unknown</span>
  return tool.available ? (
    <span className="badge badge--ok">
      <span className="badge__dot" />
      {tool.version}
    </span>
  ) : (
    <span className="badge badge--danger">
      <span className="badge__dot" />
      Not found
    </span>
  )
}

function SettingRow({ label, hint, children }) {
  return (
    <div className="setting-row">
      <span className="setting-row__text">
        <span className="setting-row__label">{label}</span>
        {hint ? <span className="setting-row__hint">{hint}</span> : null}
      </span>
      {children}
    </div>
  )
}

export default function SettingsPage() {
  const settings = useStore(settingsStore)
  const projects = useStore(projectsStore)
  const presets = useStore(presetsStore)
  const { health } = useStore(serverStore)
  const { confirm } = useDialogs()
  const toast = useToast()
  const [checking, setChecking] = useState(false)
  const usage = getStorageUsage()
  const disk = health?.disk
  const toolsMissing = health && (!health.ffmpeg?.available || !health.ffprobe?.available)
  const ai = health?.directors?.find((d) => d.id === 'ai') ?? null

  async function recheck() {
    setChecking(true)
    const result = await refreshHealth({ refresh: true })
    setChecking(false)
    toast(result ? 'System status updated' : 'Could not reach the local server', { tone: result ? 'ok' : 'error' })
  }

  async function clearProjects() {
    const ok = await confirm({
      title: `Delete all ${pluralize(projects.length, 'project')}?`,
      message: 'Every project folder, including the copies of its photos and music, will be permanently deleted. Your original files are not affected.',
      confirmLabel: 'Delete all projects',
      tone: 'danger',
    })
    if (!ok) return
    const failures = await deleteAllProjects()
    if (failures.length) toast(`${failures.length} project(s) could not be deleted: ${failures[0]}`, { tone: 'error' })
    else toast('All projects deleted', { tone: 'info' })
  }

  async function clearPresets() {
    const ok = await confirm({
      title: `Delete all ${pluralize(presets.length, 'preset')}?`,
      message: 'Your saved presets will be removed. Built-in templates are not affected.',
      confirmLabel: 'Delete presets',
      tone: 'danger',
    })
    if (!ok) return
    presetsStore.reset()
    toast('Presets deleted', { tone: 'info' })
  }

  async function resetSettings() {
    const ok = await confirm({
      title: 'Reset settings?',
      message: 'Default output and style settings return to their original values. Existing projects are not changed.',
      confirmLabel: 'Reset',
    })
    if (!ok) return
    settingsStore.reset()
    toast('Settings reset')
  }

  return (
    <div className="page">
      <header className="page-header">
        <div className="page-header__text">
          <span className="eyebrow">Preferences</span>
          <h1>Settings</h1>
          <p>Defaults apply to new blank projects. Templates override style settings and suggested output.</p>
        </div>
      </header>

      <div className="settings">
        <section className="card settings-section">
          <div className="settings-section__intro">
            <h2>Default output</h2>
            <p>Used for every new project unless a template suggests otherwise.</p>
          </div>
          <OutputFields output={settings.defaults.output} onChange={updateDefaultOutput} />
        </section>

        <section className="card settings-section">
          <div className="settings-section__intro">
            <h2>Default editing style</h2>
            <p>The starting style, speed, transitions and sync mode for blank projects.</p>
          </div>
          <StyleFields director={settings.defaults.director} onChange={updateDefaultDirector} showSyncNote={false} />
        </section>

        <section className="card settings-section">
          <div className="settings-section__intro">
            <h2>AI director (optional)</h2>
            <p>
              CineFlow’s rule-based director runs on this computer and needs no account. You can also let Anthropic’s Claude read your
              instructions; its answer is checked by CineFlow and planned the same way.
            </p>
          </div>
          <div>
            <SettingRow
              label="Anthropic Claude"
              hint={ai?.enabled ? `Set up on this computer’s CineFlow server (model ${ai.model}). The API key stays on the server.` : ai?.reason ?? 'Status unknown (server not connected).'}
            >
              <span className={`badge ${ai?.enabled ? 'badge--ok' : ''}`}>
                {ai?.enabled ? (
                  <>
                    <span className="badge__dot" />
                    Ready
                  </>
                ) : (
                  'Not set up'
                )}
              </span>
            </SettingRow>
            <SettingRow
              label="Allow sending instructions to Anthropic"
              hint="Only when you generate a plan with the AI director. Sends the instruction text and a few facts (video length, photo count, style, music tempo) — never photos, music, file names or project names. Turn off at any time."
            >
              <button
                type="button"
                role="switch"
                className="switch"
                aria-checked={settings.ai.consent}
                aria-label="Allow sending instructions to Anthropic"
                onClick={() => setAiConsent(!settings.ai.consent)}
              />
            </SettingRow>
            <SettingRow label="Director for new plans" hint="You can also switch in Step 8 before generating.">
              <SegmentedControl
                label="Director for new plans"
                value={ai?.enabled && settings.ai.provider === 'ai' ? 'ai' : 'rule-based'}
                onChange={setDirectorProvider}
                options={[
                  { value: 'rule-based', label: 'Rule-based' },
                  { value: 'ai', label: 'AI (Claude)', disabled: !ai?.enabled },
                ]}
              />
            </SettingRow>
            {ai && !ai.enabled ? (
              <div className="notice notice--info" style={{ marginTop: 8 }}>
                <Icon name="info" size={16} />
                <div className="notice__body">
                  <strong>To set it up</strong>
                  <span>
                    add these lines to the <code>.env</code> file in the CineFlow folder (never in the app or in Git), then restart CineFlow:
                  </span>
                  <pre className="settings-code">{'AI_PROVIDER=anthropic\nANTHROPIC_API_KEY=<your Anthropic API key>'}</pre>
                  <span>Using the API is billed by Anthropic to the key’s account.</span>
                </div>
              </div>
            ) : null}
          </div>
        </section>

        <section className="card settings-section">
          <div className="settings-section__intro">
            <h2>Interface</h2>
            <p>Adjust how the studio behaves.</p>
          </div>
          <div>
            <SettingRow label="Reduce motion" hint="Turns off interface animations and transition illustrations.">
              <button
                type="button"
                role="switch"
                className="switch"
                aria-checked={settings.reduceMotion}
                aria-label="Reduce motion"
                onClick={() => setReduceMotion(!settings.reduceMotion)}
              />
            </SettingRow>
          </div>
        </section>

        <section className="card settings-section">
          <div className="settings-section__intro">
            <h2>Rendering &amp; system</h2>
            <p>Status of the local server and the media tools it uses.</p>
            <button type="button" className="btn btn--sm" style={{ alignSelf: 'flex-start', marginTop: 8 }} onClick={recheck} disabled={checking}>
              {checking ? <span className="spinner spinner--sm" /> : <Icon name="refresh" size={14} />}
              Re-check
            </button>
          </div>
          <div>
            {toolsMissing ? (
              <div className="notice notice--danger" style={{ marginBottom: 8 }}>
                <Icon name="alert" size={16} />
                <div className="notice__body">
                  <strong>FFmpeg is required to import media.</strong>
                  {(!health.ffmpeg?.available ? health.ffmpeg?.error : health.ffprobe?.error) ?? 'FFmpeg was not found.'}
                </div>
              </div>
            ) : null}
            <SettingRow label="Local server" hint={health ? `Project folder: ${health.dataDir}` : 'Not connected'}>
              <span className={`badge ${health ? 'badge--ok' : 'badge--danger'}`}>
                <span className="badge__dot" />
                {health ? 'Connected' : 'Offline'}
              </span>
            </SettingRow>
            <SettingRow label="FFmpeg" hint="Renders previews and the final MP4, and makes thumbnails.">
              <ToolBadge tool={health?.ffmpeg} />
            </SettingRow>
            <SettingRow label="FFprobe" hint="Reads dimensions and durations and rejects corrupted files.">
              <ToolBadge tool={health?.ffprobe} />
            </SettingRow>
            <SettingRow
              label="Free disk space"
              hint={disk ? `${formatBytes(disk.free)} free of ${formatBytes(disk.total)} on the project folder's drive` : 'Not available'}
            >
              {disk ? (
                <span className={`badge ${disk.free < LOW_DISK_BYTES ? 'badge--warn' : 'badge--ok'}`}>
                  {disk.free < LOW_DISK_BYTES ? 'Low' : 'OK'}
                </span>
              ) : (
                <span className="badge">Unknown</span>
              )}
            </SettingRow>
            <SettingRow
              label="Memory"
              hint={health?.memory ? `${formatBytes(health.memory.free)} free of ${formatBytes(health.memory.total)}. Rendering uses about 650 MB whatever the video length.` : 'Not available'}
            >
              {health?.memory ? (
                <span className={`badge ${health.memory.free < 1.2 * 1024 ** 3 ? 'badge--warn' : 'badge--ok'}`}>{health.memory.free < 1.2 * 1024 ** 3 ? 'Low' : 'OK'}</span>
              ) : (
                <span className="badge">Unknown</span>
              )}
            </SettingRow>
            <SettingRow label="Renders" hint="One at a time, at below-normal priority so the computer stays responsive. Previews share the same queue.">
              <span className="badge">1 job</span>
            </SettingRow>
          </div>
        </section>

        <section className="card settings-section">
          <div className="settings-section__intro">
            <h2>Data</h2>
            <p>
              Projects, media, settings and presets live in the project folder, so the app window and your browser share them. This
              browser also keeps a copy of settings and presets (about <strong>{formatBytes(usage)}</strong>).
            </p>
          </div>
          <div>
            <SettingRow label="Projects" hint={pluralize(projects.length, 'project')}>
              <button type="button" className="btn btn--sm btn--danger" disabled={!projects.length} onClick={clearProjects}>
                <Icon name="trash" size={14} />
                Delete all
              </button>
            </SettingRow>
            <SettingRow label="Saved presets" hint={pluralize(presets.length, 'preset')}>
              <button type="button" className="btn btn--sm btn--danger" disabled={!presets.length} onClick={clearPresets}>
                <Icon name="trash" size={14} />
                Delete all
              </button>
            </SettingRow>
            <SettingRow label="Settings" hint="Restore the original defaults.">
              <button type="button" className="btn btn--sm" onClick={resetSettings}>
                <Icon name="refresh" size={14} />
                Reset
              </button>
            </SettingRow>
          </div>
        </section>
      </div>
    </div>
  )
}
