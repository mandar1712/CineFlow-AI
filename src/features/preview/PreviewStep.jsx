import { useEffect, useMemo, useRef, useState } from 'react'
import { formatTimecode, planStatus } from '../../../shared/director/index.js'
import { MOTION_TYPES, PLAN_TRANSITIONS } from '../../../shared/plan.js'
import CopyDetailsButton from '../../components/CopyDetailsButton.jsx'
import Icon from '../../components/Icon.jsx'
import { useStore } from '../../hooks/useStore.js'
import { previewFileUrl } from '../../services/api.js'
import { getPlanEntry, loadPlan, planStore } from '../../services/planStore.js'
import { cancelPreview, generatePreview, getPreviewEntry, loadPreview, previewStore } from '../../services/previewStore.js'
import Timeline from '../timeline/Timeline.jsx'

const ACTIVE = new Set(['queued', 'running'])
const transitionLabel = (type) => PLAN_TRANSITIONS.find((t) => t.id === type)?.label ?? type

/** Index of the clip on screen at time t (the later clip during a transition). */
function clipAt(plan, t) {
  let index = 0
  plan.clips.forEach((clip, i) => {
    if (clip.start <= t + 1e-6) index = i
  })
  return index
}

export default function PreviewStep({ project, onNavigate }) {
  const planEntry = getPlanEntry(useStore(planStore), project.id)
  const entry = getPreviewEntry(useStore(previewStore), project.id)
  const videoRef = useRef(null)
  const attempted = useRef(null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)

  useEffect(() => {
    loadPlan(project.id)
    loadPreview(project.id)
  }, [project.id])

  const plan = planEntry.plan
  const status = useMemo(() => (plan ? planStatus(plan, project) : null), [plan, project])
  const job = entry.job
  const running = Boolean(job && ACTIVE.has(job.status))
  const valid = Boolean(status?.validation.valid)

  // Render a preview automatically when the plan has none (once per plan version).
  const previewLoaded = entry.status === 'ready'
  const previewIsCurrent = entry.current
  const previewError = entry.error
  useEffect(() => {
    if (!previewLoaded || !plan || !valid || previewIsCurrent || running || previewError) return
    if (attempted.current === plan) return
    attempted.current = plan
    generatePreview(project.id)
  }, [previewLoaded, previewIsCurrent, previewError, plan, valid, running, project.id])

  // Smooth playhead while playing.
  useEffect(() => {
    if (!playing) return undefined
    let frame
    const tick = () => {
      if (videoRef.current) setTime(videoRef.current.currentTime)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  function seek(t) {
    const video = videoRef.current
    if (!video) return
    video.currentTime = Math.max(0, Math.min(t, (video.duration || plan.output.duration) - 0.01))
    setTime(video.currentTime)
  }

  function toggle() {
    const video = videoRef.current
    if (!video) return
    if (video.paused) video.play().catch(() => {})
    else video.pause()
  }

  if (planEntry.status === 'idle' || planEntry.status === 'loading') {
    return (
      <div className="plan-loading" role="status">
        <span className="spinner" /> Loading the editing plan…
      </div>
    )
  }

  if (!plan) {
    return (
      <div className="notice notice--warn">
        <Icon name="alert" size={16} />
        <div className="notice__body">
          <strong>There is no editing plan to preview yet.</strong> Generate one in Step 8.
        </div>
        <button type="button" className="btn btn--sm" onClick={() => onNavigate(8)}>
          Go to editing plan
        </button>
      </div>
    )
  }

  const D = plan.output.duration
  const preview = entry.preview
  const index = clipAt(plan, time)
  const clip = plan.clips[index]
  const photo = project.photos.find((p) => p.id === clip.photoId)
  const section = plan.sections.find((s) => s.id === clip.section)
  const failed = job?.status === 'failed' && !entry.current

  return (
    <div className="preview-step">
      {!valid ? (
        <div className="notice notice--danger">
          <Icon name="alert" size={16} />
          <div className="notice__body">
            <strong>The plan no longer matches the project.</strong> {status.validation.errors[0]?.message} Regenerate it in Step 8 to preview
            it.
          </div>
        </div>
      ) : null}

      <div className="preview-layout">
        <section className="card preview-player">
          <div className={`preview-player__screen preview-player__screen--${plan.output.width > plan.output.height ? 'wide' : plan.output.width === plan.output.height ? 'square' : 'tall'}`}>
            {preview ? (
              <video
                ref={videoRef}
                key={preview.key}
                src={previewFileUrl(project.id, preview.key)}
                preload="auto"
                playsInline
                onClick={toggle}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => setPlaying(false)}
                onSeeked={(event) => setTime(event.currentTarget.currentTime)}
                onTimeUpdate={(event) => !playing && setTime(event.currentTarget.currentTime)}
              />
            ) : (
              <div className="preview-player__placeholder">
                {running ? <span className="spinner" /> : <Icon name="monitor" size={28} />}
                <span>{running ? 'Rendering the preview…' : 'No preview yet'}</span>
              </div>
            )}
            {preview && !entry.current ? <span className="preview-player__stale badge badge--warn">Out of date</span> : null}
          </div>

          <div className="preview-controls">
            <button type="button" className="player__toggle" onClick={toggle} disabled={!preview} aria-label={playing ? 'Pause' : 'Play'}>
              <Icon name={playing ? 'pause' : 'play'} size={18} strokeWidth={2.2} />
            </button>
            <input
              className="preview-controls__scrub"
              type="range"
              min={0}
              max={D}
              step={0.01}
              value={Math.min(time, D)}
              disabled={!preview}
              aria-label="Preview position"
              onChange={(event) => seek(Number(event.target.value))}
            />
            <span className="preview-controls__time">
              {formatTimecode(time)} / {formatTimecode(D)}
            </span>
          </div>

          {running ? (
            <div className="render-job">
              <div className="render-job__head">
                <span className="spinner" />
                <strong>{preview ? 'Updating the preview' : 'Rendering the preview'}… {Math.round((job.progress ?? 0) * 100)}%</strong>
                <span className="muted small">{job.status === 'queued' ? 'Waiting for another render to finish' : job.stage}</span>
                <button type="button" className="btn btn--sm btn--ghost" onClick={() => cancelPreview(project.id, job.id)}>
                  Cancel
                </button>
              </div>
              <div className="progress render-job__bar">
                <div className="progress__bar" style={{ width: `${Math.round((job.progress ?? 0) * 100)}%` }} />
              </div>
            </div>
          ) : failed ? (
            <div className="notice notice--danger" role="alert">
              <Icon name="alert" size={16} />
              <div className="notice__body">
                <strong>The preview could not be rendered.</strong>
                {job.error?.message}
              </div>
              <CopyDetailsButton details={{ step: 'preview', projectId: project.id, job }} />
              <button type="button" className="btn btn--sm" onClick={() => generatePreview(project.id)}>
                Try again
              </button>
            </div>
          ) : preview && !entry.current && valid ? (
            <div className="notice notice--warn">
              <Icon name="alert" size={16} />
              <div className="notice__body">The plan changed since this preview was made.</div>
              <button type="button" className="btn btn--sm" onClick={() => generatePreview(project.id)}>
                Update preview
              </button>
            </div>
          ) : null}
          {entry.error && !running ? <p className="field__error">{entry.error}</p> : null}
        </section>

        <aside className="preview-aside">
          <section className="card card--pad">
            <div className="panel-title">
              <h3>Now showing</h3>
              <span className="badge">
                Clip {index + 1} of {plan.clips.length}
              </span>
            </div>
            <dl className="info-list">
              <dt>Photo</dt>
              <dd>{photo?.name ?? 'Missing photo'}</dd>
              <dt>Section</dt>
              <dd>{section?.label ?? '—'}</dd>
              <dt>On screen</dt>
              <dd>
                {formatTimecode(clip.start)} – {formatTimecode(clip.end)}
              </dd>
              <dt>Transition in</dt>
              <dd>{index === 0 ? `Fade-in ${plan.video.fadeIn}s` : `${transitionLabel(clip.transition.type)}${clip.transition.duration ? ` · ${clip.transition.duration}s` : ''}`}</dd>
              <dt>Motion</dt>
              <dd>{MOTION_TYPES.find((m) => m.id === clip.motion.type)?.label ?? clip.motion.type}</dd>
            </dl>
          </section>
          <section className="card card--pad">
            <div className="panel-title">
              <h3>About this preview</h3>
            </div>
            <p className="small">
              A quick draft render{preview ? ` (${preview.width}×${preview.height})` : ''} made by the same renderer as the final video: the same timing,
              motion, transitions, titles, look and music, at a lower resolution and quality. Render the full video in Step 10.
            </p>
            <div className="step-inline-actions">
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => onNavigate(8)}>
                <Icon name="timeline" size={14} />
                Edit plan
              </button>
              <button type="button" className="btn btn--sm btn--primary" onClick={() => onNavigate(10)}>
                <Icon name="export" size={14} />
                Render full video
              </button>
            </div>
          </section>
        </aside>
      </div>

      <Timeline project={project} plan={plan} selectedIndex={index} onSelect={(i) => seek(plan.clips[i].start + 0.02)} playhead={preview ? time : null} />
      <p className="muted small">Click a clip to jump to it. The white line follows playback.</p>
    </div>
  )
}
