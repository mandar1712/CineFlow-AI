import { formatTimecode, setVideoSettings } from '../../../shared/director/index.js'
import { DEFAULT_ADJUSTMENTS, LOOKS, PLAN_LIMITS } from '../../../shared/plan.js'
import { useToast } from '../../components/feedbackContext.js'
import { applyEdit } from '../../services/planStore.js'

function Slider({ label, value, min, max, step, onChange, format }) {
  return (
    <label className="video-settings__slider">
      <span className="video-settings__label">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} aria-label={label} onChange={(event) => onChange(Number(event.target.value))} />
      <span className="video-settings__value">{format(value)}</span>
    </label>
  )
}

const percent = (value) => (value > 0 ? `${Math.round(value * 100)}%` : 'Off')
const signed = (value) => (value === 0 ? '0' : `${value > 0 ? '+' : ''}${Math.round(value * 100)}`)
const times = (value) => `${Number(value).toFixed(2)}×`

/** Editable whole-video look: colour look, vignette, grain, colour adjustments, letterbox and fades. */
export default function VideoSettings({ plan, project }) {
  const toast = useToast()
  const video = plan.video
  const a = { ...DEFAULT_ADJUSTMENTS, ...video.adjustments }
  const maxFade = Math.min(PLAN_LIMITS.maxFade, plan.output.duration / 2)

  function change(patch) {
    const result = applyEdit(project.id, (p) => setVideoSettings(p, patch, project))
    if (!result.ok) toast(result.message, { tone: 'error' })
  }

  const changed = video.look !== 'none' || video.vignette > 0 || video.grain > 0 || a.brightness !== 0 || a.contrast !== 1 || a.saturation !== 1

  return (
    <section className="card card--pad video-settings">
      <div className="panel-title">
        <h3>Look &amp; finish</h3>
        {changed ? (
          <button type="button" className="btn btn--sm btn--ghost" onClick={() => change({ look: 'none', vignette: 0, grain: 0, ...DEFAULT_ADJUSTMENTS })}>
            Reset look
          </button>
        ) : null}
      </div>
      <label className="field">
        <span className="field__label">Colour look</span>
        <select className="select" value={video.look ?? 'none'} onChange={(event) => change({ look: event.target.value })}>
          {LOOKS.map((look) => (
            <option key={look.id} value={look.id}>
              {look.label} — {look.description}
            </option>
          ))}
        </select>
      </label>
      <Slider label="Vignette" value={video.vignette ?? 0} min={0} max={1} step={0.05} format={percent} onChange={(v) => change({ vignette: v })} />
      <Slider label="Film grain" value={video.grain ?? 0} min={0} max={1} step={0.05} format={percent} onChange={(v) => change({ grain: v })} />
      <Slider label="Brightness" value={a.brightness} min={-0.3} max={0.3} step={0.01} format={signed} onChange={(v) => change({ brightness: v })} />
      <Slider label="Contrast" value={a.contrast} min={0.5} max={1.6} step={0.05} format={times} onChange={(v) => change({ contrast: v })} />
      <Slider label="Saturation" value={a.saturation} min={0} max={1.6} step={0.05} format={(v) => (v === 0 ? 'B&W' : times(v))} onChange={(v) => change({ saturation: v })} />
      <div className="video-settings__row">
        <span className="video-settings__label">Letterbox</span>
        <button type="button" role="switch" className="switch" aria-checked={video.letterbox} aria-label="Letterbox" onClick={() => change({ letterbox: !video.letterbox })} />
      </div>
      <div className="video-settings__row">
        <label className="video-settings__fade">
          <span className="video-settings__label">Fade in</span>
          <input className="input inspector__small-input" type="number" min={0} max={maxFade} step={0.1} value={video.fadeIn} aria-label="Fade in seconds" onChange={(event) => event.target.value !== '' && change({ fadeIn: event.target.value })} />
          <span className="muted small">s</span>
        </label>
        <label className="video-settings__fade">
          <span className="video-settings__label">Fade out</span>
          <input className="input inspector__small-input" type="number" min={0} max={maxFade} step={0.1} value={video.fadeOut} aria-label="Fade out seconds" onChange={(event) => event.target.value !== '' && change({ fadeOut: event.target.value })} />
          <span className="muted small">s</span>
        </label>
      </div>
      <dl className="info-list video-settings__info">
        <dt>Music</dt>
        <dd>
          {plan.audio.musicId ? `${project.music?.name ?? 'Track'} from ${formatTimecode(plan.audio.startOffset)} · fade in ${plan.audio.fadeIn}s, out ${plan.audio.fadeOut}s` : 'No music'}
        </dd>
        <dt>Titles</dt>
        <dd>{plan.overlays.length ? plan.overlays.map((o) => `“${o.text}” at ${formatTimecode(o.start)}`).join(', ') : 'None'}</dd>
      </dl>
      <p className="muted small">These start from your Director instructions. Changes here are kept until you regenerate the whole plan.</p>
    </section>
  )
}
