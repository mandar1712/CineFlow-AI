import { useMemo } from 'react'
import { cutPoints, formatTimecode, slotsFromPlan } from '../../../shared/director/index.js'
import { PLAN_TRANSITIONS } from '../../../shared/plan.js'
import { thumbUrl } from '../../services/api.js'

const RULER_STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60]
const pct = (seconds, duration) => `${(seconds / duration) * 100}%`
const transitionLabel = (type) => PLAN_TRANSITIONS.find((t) => t.id === type)?.label ?? type

/** Music energy for the part of the track the video uses, as an SVG area path (0–100 × 0–1000). */
function energyPath(energy, duration) {
  if (!energy?.values?.length) return null
  const points = []
  const samples = 200
  for (let i = 0; i <= samples; i += 1) {
    const t = (i / samples) * duration
    const index = Math.min(energy.values.length - 1, Math.max(0, Math.floor((energy.offset + t) / energy.step)))
    points.push(`L${((i / samples) * 1000).toFixed(1)} ${(100 - energy.values[index] * 90).toFixed(1)}`)
  }
  return `M0 100 ${points.join(' ')} L1000 100 Z`
}

/** Horizontal timeline of a plan: sections, clips, transitions, titles, music energy and beats. */
export default function Timeline({ project, plan, selectedIndex, onSelect, zoom = 1, energy = null, playhead = null }) {
  const D = plan.output.duration
  const slots = useMemo(() => slotsFromPlan(plan), [plan])
  const cuts = useMemo(() => cutPoints(slots), [slots])
  const photos = useMemo(() => new Map(project.photos.map((p) => [p.id, p])), [project.photos])
  const energyArea = useMemo(() => energyPath(energy, D), [energy, D])
  const step = RULER_STEPS.find((s) => D / s <= 12 * zoom) ?? 60
  const ticks = []
  for (let t = 0; t <= D + 1e-6; t += step) ticks.push(Math.round(t * 1000) / 1000)

  return (
    <div className="tl">
      <div className="tl__scroll">
        <div className="tl__canvas" style={{ width: `${zoom * 100}%` }}>
          {playhead != null ? <span className="tl__playhead" style={{ left: pct(Math.min(Math.max(playhead, 0), D), D) }} aria-hidden="true" /> : null}
          <div className="tl__ruler" aria-hidden="true">
            {ticks.map((t) => (
              <span key={t} className="tl__tick" style={{ left: pct(t, D) }}>
                {formatTimecode(t)}
              </span>
            ))}
          </div>

          <div className="tl__lane tl__lane--sections">
            {plan.sections.map((section) => (
              <div
                key={section.id}
                className={`tl__section tl__section--${section.type}`}
                style={{ left: pct(section.start, D), width: pct(section.end - section.start, D) }}
                title={`${section.label}: ${formatTimecode(section.start)}–${formatTimecode(section.end)}`}
              >
                <span>{section.label}</span>
              </div>
            ))}
          </div>

          <div className="tl__lane tl__lane--clips" role="listbox" aria-label="Clips">
            {slots.map((slot, i) => {
              const photo = photos.get(slot.photoId)
              const selected = i === selectedIndex
              return (
                <button
                  key={slot.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  className={`tl__clip ${selected ? 'tl__clip--selected' : ''} ${slot.locked ? 'tl__clip--locked' : ''}`}
                  style={{ left: pct(cuts[i], D), width: pct(slot.hold, D) }}
                  title={`Clip ${i + 1}: ${photo?.name ?? 'missing photo'} · ${slot.hold.toFixed(2)}s · ${slot.motion.type}`}
                  aria-label={`Clip ${i + 1}, ${photo?.name ?? 'missing photo'}, ${slot.hold.toFixed(1)} seconds`}
                  onClick={() => onSelect(i)}
                >
                  {photo && !photo.missing ? <img src={thumbUrl(project.id, photo)} alt="" loading="lazy" draggable={false} /> : null}
                  <span className="tl__clip-index">{i + 1}</span>
                </button>
              )
            })}
            {plan.clips.map((clip, i) =>
              i > 0 ? (
                <span
                  key={`t-${clip.id}`}
                  className={`tl__transition ${clip.transition.type === 'cut' ? 'tl__transition--cut' : ''}`}
                  style={
                    clip.transition.type === 'cut'
                      ? { left: pct(cuts[i], D) }
                      : { left: pct(clip.start, D), width: pct(clip.transition.duration, D) }
                  }
                  title={`${transitionLabel(clip.transition.type)}${clip.transition.duration ? ` · ${clip.transition.duration}s` : ''}`}
                  aria-hidden="true"
                />
              ) : null,
            )}
            {plan.video.fadeIn > 0 ? <span className="tl__fade tl__fade--in" style={{ width: pct(plan.video.fadeIn, D) }} title={`Fade in ${plan.video.fadeIn}s`} /> : null}
            {plan.video.fadeOut > 0 ? <span className="tl__fade tl__fade--out" style={{ width: pct(plan.video.fadeOut, D) }} title={`Fade out ${plan.video.fadeOut}s`} /> : null}
          </div>

          <div className="tl__lane tl__lane--overlays">
            {plan.overlays.length === 0 ? <span className="tl__empty">No titles</span> : null}
            {plan.overlays.map((overlay) => (
              <span key={overlay.id} className="tl__overlay" style={{ left: pct(overlay.start, D), width: pct(overlay.end - overlay.start, D) }} title={`“${overlay.text}” ${formatTimecode(overlay.start)}–${formatTimecode(overlay.end)}`}>
                {overlay.text}
              </span>
            ))}
          </div>

          {energyArea ? (
            <div className="tl__lane tl__lane--energy" title="Music energy (estimate)">
              <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
                <path d={energyArea} />
              </svg>
            </div>
          ) : null}

          <div className="tl__lane tl__lane--beats">
            {plan.beats?.positions?.length ? (
              plan.beats.positions.map((t) => <span key={t} className="tl__beat" style={{ left: pct(t, D) }} title={`Beat ≈ ${formatTimecode(t)}`} />)
            ) : (
              <span className="tl__empty">No beat markers in this plan. Analyse the music (Step 7) and regenerate to sync cuts to the beat.</span>
            )}
          </div>
        </div>
      </div>
      <div className="tl__legend" aria-hidden="true">
        <span><i className="tl__key tl__key--transition" /> Transition</span>
        <span><i className="tl__key tl__key--cut" /> Cut</span>
        <span><i className="tl__key tl__key--locked" /> Locked duration</span>
        <span><i className="tl__key tl__key--fade" /> Video fade</span>
      </div>
    </div>
  )
}
