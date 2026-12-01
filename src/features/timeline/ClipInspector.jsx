import { useState } from 'react'
import {
  MIN_HOLD,
  formatTimecode,
  maxTransitionFor,
  moveClip,
  nearestBeat,
  setClipHold,
  snapCutToBeat,
  setMotion,
  setTransition,
  slotsFromPlan,
  unlockClip,
} from '../../../shared/director/index.js'
import { MOTION_TYPES, PLAN_TRANSITIONS } from '../../../shared/plan.js'
import Icon from '../../components/Icon.jsx'
import { thumbUrl } from '../../services/api.js'
import { applyEdit } from '../../services/planStore.js'

/** Edits one clip: duration, incoming transition, motion and position. */
export default function ClipInspector({ project, plan, index, onSelect }) {
  const slots = slotsFromPlan(plan)
  const slot = slots[index]
  const clip = plan.clips[index]
  const photo = project.photos.find((p) => p.id === clip.photoId)
  const section = plan.sections.find((s) => s.id === clip.section)
  const maxTransition = index > 0 ? maxTransitionFor(slots[index - 1].hold, slot.hold) : 0

  const [holdText, setHoldText] = useState(slot.hold.toFixed(2))
  const [transitionText, setTransitionText] = useState(String(clip.transition.duration || Math.min(0.6, maxTransition)))
  const [error, setError] = useState(null)

  function run(operation) {
    const result = applyEdit(project.id, operation)
    setError(result.ok ? null : result.message)
    return result.ok
  }

  function commitHold() {
    const value = Number(holdText)
    if (!Number.isFinite(value) || Math.abs(value - slot.hold) < 0.005) return
    run((p) => setClipHold(p, index, value, project))
  }

  function changeTransition(type, durationText = transitionText) {
    run((p) => setTransition(p, index, { type, duration: type === 'cut' ? 0 : Number(durationText) }, project))
  }

  function move(to) {
    if (run((p) => moveClip(p, index, to, project))) onSelect(to)
  }

  return (
    <section className="card inspector">
      <div className="inspector__head">
        <div className="inspector__thumb">
          {photo && !photo.missing ? <img src={thumbUrl(project.id, photo)} alt={photo.name} /> : <Icon name="image" size={22} />}
        </div>
        <div className="inspector__title">
          <span className="eyebrow">
            Clip {index + 1} of {plan.clips.length} · {section?.label}
          </span>
          <h3 title={photo?.name}>{photo?.name ?? 'Missing photo'}</h3>
          <span className="muted small">
            On screen {formatTimecode(clip.start)} – {formatTimecode(clip.end)}
          </span>
        </div>
        <div className="inspector__move">
          <button type="button" className="icon-btn" aria-label="Move photo earlier" disabled={index === 0} onClick={() => move(index - 1)}>
            <Icon name="chevronLeft" size={16} />
          </button>
          <button type="button" className="icon-btn" aria-label="Move photo later" disabled={index === plan.clips.length - 1} onClick={() => move(index + 1)}>
            <Icon name="chevronRight" size={16} />
          </button>
        </div>
      </div>

      {error ? (
        <div className="notice notice--danger" role="alert">
          <Icon name="alert" size={16} />
          <div className="notice__body">{error}</div>
        </div>
      ) : null}

      <div className="inspector__grid">
        <label className="field">
          <span className="field__label">
            Duration
            <span className="field__hint">{slot.locked ? 'Locked' : `min ${MIN_HOLD}s`}</span>
          </span>
          <div className="inspector__inline">
            <input
              className="input"
              type="number"
              min={MIN_HOLD}
              step={0.1}
              value={holdText}
              aria-label="Clip duration in seconds"
              onChange={(event) => setHoldText(event.target.value)}
              onBlur={commitHold}
              onKeyDown={(event) => event.key === 'Enter' && commitHold()}
            />
            <span className="muted small">s</span>
            {slot.locked ? (
              <button type="button" className="btn btn--sm btn--ghost" onClick={() => run((p) => unlockClip(p, index, project))} title="Let regeneration change this duration again">
                <Icon name="lock" size={13} />
                Unlock
              </button>
            ) : null}
          </div>
          <span className="field__hint">Other clips in the section adjust so the video stays {formatTimecode(plan.output.duration)}.</span>
          {plan.beats?.positions?.length && index < plan.clips.length - 1 ? (
            <button
              type="button"
              className="btn btn--sm btn--ghost inspector__snap"
              onClick={() => run((p) => snapCutToBeat(p, index + 1, project))}
              title={`Move the cut at the end of this clip to the nearest beat (≈ ${formatTimecode(nearestBeat(plan, clip.end - (plan.clips[index + 1]?.transition.duration ?? 0) / 2) ?? 0)})`}
            >
              <Icon name="pulse" size={13} />
              Snap end to beat
            </button>
          ) : null}
        </label>

        <div className="field">
          <span className="field__label">
            Transition in
            {index > 0 && clip.transition.type !== 'cut' ? <span className="field__hint">max {maxTransition}s</span> : null}
          </span>
          {index === 0 ? (
            <span className="muted small">The first clip starts the video (fade-in {plan.video.fadeIn}s).</span>
          ) : (
            <div className="inspector__inline">
              <select className="select" value={clip.transition.type} aria-label="Transition type" onChange={(event) => changeTransition(event.target.value)}>
                {PLAN_TRANSITIONS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              {clip.transition.type !== 'cut' ? (
                <>
                  <input
                    className="input inspector__small-input"
                    type="number"
                    min={0.1}
                    max={maxTransition}
                    step={0.05}
                    value={transitionText}
                    aria-label="Transition duration in seconds"
                    onChange={(event) => setTransitionText(event.target.value)}
                    onBlur={() => Number(transitionText) !== clip.transition.duration && changeTransition(clip.transition.type)}
                    onKeyDown={(event) => event.key === 'Enter' && changeTransition(clip.transition.type)}
                  />
                  <span className="muted small">s</span>
                </>
              ) : null}
            </div>
          )}
        </div>

        <div className="field">
          <span className="field__label">Motion</span>
          <div className="inspector__inline">
            <select
              className="select"
              value={clip.motion.type}
              aria-label="Motion type"
              onChange={(event) => run((p) => setMotion(p, index, { type: event.target.value, intensity: clip.motion.intensity || 0.45 }, project))}
            >
              {MOTION_TYPES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          {clip.motion.type !== 'none' ? (
            <label className="inspector__range">
              <span className="muted small">Strength</span>
              <input
                type="range"
                min={0.05}
                max={1}
                step={0.05}
                value={clip.motion.intensity}
                aria-label="Motion strength"
                onChange={(event) => run((p) => setMotion(p, index, { type: clip.motion.type, intensity: Number(event.target.value) }, project))}
              />
              <span className="muted small">{Math.round(clip.motion.intensity * 100)}%</span>
            </label>
          ) : null}
        </div>
      </div>
    </section>
  )
}
