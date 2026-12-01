import { useEffect, useMemo, useState } from 'react'
import { formatTimecode, planStatus } from '../../../shared/director/index.js'
import { useDialogs, useToast } from '../../components/feedbackContext.js'
import CopyDetailsButton from '../../components/CopyDetailsButton.jsx'
import EmptyState from '../../components/EmptyState.jsx'
import MediaToolsNotice from '../media/MediaToolsNotice.jsx'
import Icon from '../../components/Icon.jsx'
import { useClock } from '../../hooks/useClock.js'
import { useStore } from '../../hooks/useStore.js'
import { api, exportFileUrl } from '../../services/api.js'
import { getPlanEntry, loadPlan, planStore } from '../../services/planStore.js'
import { setExports } from '../../services/projectsStore.js'
import { cancelRender, getRenderEntry, loadLatestRender, renderStore, startRender } from '../../services/renderStore.js'
import { serverStore } from '../../services/serverStore.js'
import { formatBytes, formatRelativeTime } from '../../utils/format.js'

const ACTIVE = new Set(['queued', 'running'])

function elapsed(job, now) {
  if (!job?.startedAt) return null
  const end = job.finishedAt ?? now
  return formatTimecode(Math.max(0, (end - job.startedAt) / 1000))
}

function JobPanel({ project, job, now, onCancel, onRetry }) {
  if (!job) return null
  if (job.status === 'queued') {
    return (
      <div className="render-job">
        <div className="render-job__head">
          <span className="spinner" />
          <strong>Waiting to start</strong>
          <span className="muted small">{job.queuePosition > 0 ? `Position ${job.queuePosition} in the queue · one render runs at a time` : 'Starting…'}</span>
          <button type="button" className="btn btn--sm btn--ghost" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    )
  }
  if (job.status === 'running') {
    const percent = Math.round(job.progress * 100)
    return (
      <div className="render-job" role="status" aria-live="polite">
        <div className="render-job__head">
          <span className="spinner" />
          <strong>Rendering… {percent}%</strong>
          <span className="muted small">
            {job.stage} · {elapsed(job, now)} elapsed
          </span>
          <button type="button" className="btn btn--sm btn--danger" onClick={onCancel} disabled={job.stage === 'Cancelling…'}>
            <Icon name="x" size={14} />
            Cancel
          </button>
        </div>
        <div className="progress render-job__bar">
          <div className="progress__bar" style={{ width: `${percent}%` }} />
        </div>
      </div>
    )
  }
  if (job.status === 'failed') {
    return (
      <div className="notice notice--danger" role="alert">
        <Icon name="alert" size={16} />
        <div className="notice__body">
          <strong>The render failed.</strong>
          {job.error?.message}
        </div>
        <CopyDetailsButton details={{ step: 'render', projectId: project.id, job }} />
        <button type="button" className="btn btn--sm" onClick={onRetry}>
          Try again
        </button>
      </div>
    )
  }
  if (job.status === 'cancelled') {
    return (
      <div className="notice notice--info">
        <Icon name="info" size={16} />
        <div className="notice__body">The render was cancelled. Nothing was saved and temporary files were removed.</div>
      </div>
    )
  }
  if (job.status === 'done' && job.export && project.exports.some((e) => e.id === job.export.id)) {
    return (
      <div className="notice notice--ok">
        <Icon name="check" size={16} />
        <div className="notice__body">
          <strong>Your video is ready.</strong>
          Rendered in {elapsed(job, now)}.{job.warnings?.length ? ` ${job.warnings.join(' ')}` : ''}
        </div>
      </div>
    )
  }
  return null
}

export default function RenderStep({ project, onNavigate }) {
  const planSnapshot = useStore(planStore)
  const renderSnapshot = useStore(renderStore)
  const { health } = useStore(serverStore)
  const planEntry = getPlanEntry(planSnapshot, project.id)
  const renderEntry = getRenderEntry(renderSnapshot, project.id)
  const { confirm } = useDialogs()
  const toast = useToast()
  const now = useClock()
  const [selectedId, setSelectedId] = useState(null)

  useEffect(() => {
    loadPlan(project.id)
    loadLatestRender(project.id)
  }, [project.id])

  const plan = planEntry.plan
  const status = useMemo(() => (plan ? planStatus(plan, project) : null), [plan, project])
  const job = renderEntry.job
  const busy = job && ACTIVE.has(job.status)
  const exports = project.exports ?? []
  const selected = exports.find((e) => e.id === selectedId) ?? exports.find((e) => !e.missing) ?? null
  const fullPath = (item) => (health?.dataDir ? `${health.dataDir}\\projects\\${project.id}\\renders\\${item.name}` : item.name)

  async function render() {
    if (status?.stale) {
      const ok = await confirm({
        title: 'Render an out-of-date plan?',
        message: 'Your photos, music or Director settings changed after this plan was generated. The video will follow the saved plan, not the latest settings.',
        confirmLabel: 'Render anyway',
      })
      if (!ok) return
    }
    const result = await startRender(project.id)
    if (!result.ok) toast(result.error.message, { tone: 'error' })
  }

  async function cancel() {
    const ok = await confirm({ title: 'Cancel the render?', message: 'The partial video and temporary files will be removed.', confirmLabel: 'Cancel render', cancelLabel: 'Keep rendering', tone: 'danger' })
    if (ok) await cancelRender(project.id, job.id)
  }

  async function remove(item) {
    const ok = await confirm({
      title: `Delete “${item.name}”?`,
      message: 'The video file will be permanently deleted from the project folder.',
      confirmLabel: 'Delete video',
      tone: 'danger',
    })
    if (!ok) return
    try {
      const { project: saved } = await api.deleteExport(project.id, item.id)
      setExports(project.id, saved.exports)
      toast('Video deleted', { tone: 'info' })
    } catch (error) {
      toast(error.message, { tone: 'error' })
    }
  }

  async function reveal(item) {
    try {
      await api.revealExport(project.id, item.id)
    } catch (error) {
      toast(error.message, { tone: 'error' })
    }
  }

  const toolsMissing = health && !health.ffmpeg?.available
  const lowDisk = health?.disk && plan && health.disk.free < plan.output.duration * 30 * 0.15 * 1024 * 1024 + 300 * 1024 * 1024
  const canRender = plan && status?.validation.valid && !busy && !toolsMissing

  return (
    <div className="render-step">
      <MediaToolsNotice />
      {lowDisk ? (
        <div className="notice notice--warn">
          <Icon name="alert" size={16} />
          <div className="notice__body">
            <strong>Disk space is low.</strong> {formatBytes(health.disk.free)} is free on the project folder's drive; rendering this video may need
            more. Free up space before rendering.
          </div>
        </div>
      ) : null}
      <section className="card card--pad">
        <div className="panel-title">
          <h3>
            <Icon name="export" size={16} /> Render MP4
          </h3>
          <span className="badge">H.264 · AAC · MP4</span>
        </div>

        {planEntry.status === 'loading' || planEntry.status === 'idle' ? (
          <p className="muted small">Loading the editing plan…</p>
        ) : !plan ? (
          <div className="notice notice--warn">
            <Icon name="alert" size={16} />
            <div className="notice__body">
              <strong>There is no editing plan yet.</strong> Generate one in Step 8, then render it here.
            </div>
            <button type="button" className="btn btn--sm" onClick={() => onNavigate(8)}>
              Go to editing plan
            </button>
          </div>
        ) : (
          <>
            <dl className="info-list render-step__specs">
              <dt>Frame</dt>
              <dd>
                {plan.output.width} × {plan.output.height} · {plan.output.fps} FPS
              </dd>
              <dt>Length</dt>
              <dd>
                {formatTimecode(plan.output.duration)} · {plan.clips.length} clips
              </dd>
              <dt>Music</dt>
              <dd>{plan.audio.musicId ? `${project.music?.name ?? 'Track'} from ${formatTimecode(plan.audio.startOffset)}` : 'None'}</dd>
              <dt>Effects</dt>
              <dd>
                {[...new Set(plan.clips.slice(1).map((c) => c.transition.type))].length} transition types ·{' '}
                {plan.video.letterbox ? 'letterbox · ' : ''}
                {plan.overlays.length ? `${plan.overlays.length} title${plan.overlays.length === 1 ? '' : 's'}` : 'no titles'}
              </dd>
            </dl>
            {!status.validation.valid ? (
              <div className="notice notice--danger">
                <Icon name="alert" size={16} />
                <div className="notice__body">
                  <strong>The plan no longer matches the project.</strong> {status.validation.errors[0]?.message} Regenerate it in Step 8.
                </div>
              </div>
            ) : status.stale ? (
              <div className="notice notice--warn">
                <Icon name="alert" size={16} />
                <div className="notice__body">
                  <strong>The plan is out of date.</strong> Your settings changed after it was generated; regenerate it in Step 8 or render
                  it as it is.
                </div>
              </div>
            ) : null}
            <div className="render-step__actions">
              <button type="button" className="btn btn--primary btn--lg" disabled={!canRender} onClick={render}>
                <Icon name="film" size={17} />
                {exports.length ? 'Render again' : 'Render video'}
              </button>
              <span className="muted small">
                One render runs at a time. A plain edit takes about 2× the video length on a typical PC; colour looks, vignette and film
                grain can make it several times slower.
              </span>
            </div>
          </>
        )}

        {renderEntry.error && !busy ? <p className="field__error">{renderEntry.error}</p> : null}
        <JobPanel project={project} job={job} now={now} onCancel={cancel} onRetry={render} />
      </section>

      {exports.length === 0 ? (
        <EmptyState icon="film" title="No videos yet">
          Rendered videos are saved in the project folder and listed here.
        </EmptyState>
      ) : (
        <section className="card card--pad">
          <div className="panel-title">
            <h3>Rendered videos</h3>
            <span className="muted small">{exports.length} in this project</span>
          </div>
          {selected ? (
            <div className="render-player">
              <video key={selected.id} src={exportFileUrl(project.id, selected)} controls preload="metadata" className={`render-player__video render-player__video--${selected.width > selected.height ? 'wide' : 'tall'}`} />
              <div className="render-player__meta">
                <strong>{selected.name}</strong>
                <span className="muted small">
                  {selected.width}×{selected.height} · {formatTimecode(selected.duration)} · {formatBytes(selected.size)} · rendered {formatRelativeTime(selected.createdAt, now).toLowerCase()}
                </span>
                <span className="render-player__path" title="Saved here">
                  <Icon name="folder" size={13} /> {fullPath(selected)}
                </span>
                <div className="render-player__actions">
                  <a className="btn btn--sm" href={exportFileUrl(project.id, selected, { download: true })}>
                    <Icon name="export" size={14} />
                    Download
                  </a>
                  <button type="button" className="btn btn--sm btn--ghost" onClick={() => reveal(selected)}>
                    <Icon name="folder" size={14} />
                    Show in folder
                  </button>
                </div>
              </div>
            </div>
          ) : null}
          <ul className="export-list">
            {exports.map((item) => (
              <li key={item.id} className={`export-list__item ${selected?.id === item.id ? 'export-list__item--active' : ''}`}>
                <button type="button" className="export-list__main" onClick={() => setSelectedId(item.id)} disabled={item.missing}>
                  <Icon name={item.missing ? 'alert' : 'play'} size={14} />
                  <span className="export-list__name">{item.name}</span>
                  <span className="muted small">
                    {item.missing ? 'File missing from the project folder' : `${formatTimecode(item.duration)} · ${formatBytes(item.size)} · ${formatRelativeTime(item.createdAt, now)}`}
                  </span>
                </button>
                <button type="button" className="icon-btn icon-btn--danger" aria-label={`Delete ${item.name}`} onClick={() => remove(item)}>
                  <Icon name="trash" size={15} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
