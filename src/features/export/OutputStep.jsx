import { useState } from 'react'
import {
  ASPECT_RATIOS,
  DURATION_LIMITS,
  DURATION_PRESETS,
  EXPORT_FORMAT,
  RESOLUTIONS,
} from '../../../shared/constants.js'
import {
  averageSecondsPerPhoto,
  getFrameCount,
  getFrameSize,
  resolveDuration,
  validateOutput,
} from '../../../shared/output.js'
import Icon from '../../components/Icon.jsx'
import OptionCards from '../../components/OptionCards.jsx'
import SegmentedControl from '../../components/SegmentedControl.jsx'
import { updateProject } from '../../services/projectsStore.js'
import { formatDuration, formatSecondsShort } from '../../utils/format.js'

export function AspectGlyph({ ratio, size = 34 }) {
  const scale = size / Math.max(ratio.w, ratio.h)
  return (
    <span className="aspect-glyph" style={{ width: size, height: size }}>
      <span style={{ width: ratio.w * scale, height: ratio.h * scale }} />
    </span>
  )
}

/** Output settings editor used by the project workflow (and by Settings for defaults). */
export function OutputFields({ output, onChange, showSummary = false, photoCount = 0, musicSeconds = 0 }) {
  const [customText, setCustomText] = useState(String(output.customDuration))
  const isCustom = output.durationPreset === 'custom'
  const preview = isCustom ? { ...output, customDuration: Number(customText) } : output
  const { errors } = validateOutput(preview)
  const duration = resolveDuration(preview)
  const frame = getFrameSize(output.aspectRatio, output.resolution)
  const perPhoto = averageSecondsPerPhoto(duration, photoCount)

  function handleCustom(text) {
    setCustomText(text)
    const value = Number(text)
    if (text.trim() !== '' && Number.isFinite(value)) onChange({ customDuration: value })
  }

  return (
    <div className={showSummary ? 'output-layout' : ''}>
      <div className="output-fields">
        <section className="field-block">
          <div className="field-block__head">
            <h3>
              <Icon name="clock" size={16} /> Duration
            </h3>
            <span className="muted small">
              {DURATION_LIMITS.min}–{DURATION_LIMITS.max} seconds
            </span>
          </div>
          <div className="duration-row">
            <SegmentedControl
              label="Duration"
              value={output.durationPreset}
              onChange={(value) => onChange({ durationPreset: value })}
              options={[
                ...DURATION_PRESETS.map((seconds) => ({ value: seconds, label: `${seconds}s` })),
                { value: 'custom', label: 'Custom' },
              ]}
            />
            {isCustom ? (
              <label className="custom-duration">
                <input
                  className="input"
                  type="number"
                  inputMode="numeric"
                  min={DURATION_LIMITS.min}
                  max={DURATION_LIMITS.max}
                  step={1}
                  value={customText}
                  aria-label="Custom duration in seconds"
                  aria-invalid={Boolean(errors.duration)}
                  onChange={(event) => handleCustom(event.target.value)}
                />
                <span className="muted">seconds</span>
              </label>
            ) : null}
          </div>
          {errors.duration ? <span className="field__error">{errors.duration}</span> : null}
        </section>

        <section className="field-block">
          <div className="field-block__head">
            <h3>
              <Icon name="ratio" size={16} /> Aspect ratio
            </h3>
          </div>
          <OptionCards
            label="Aspect ratio"
            columns={3}
            options={ASPECT_RATIOS.map((ratio) => ({
              ...ratio,
              label: `${ratio.id} · ${ratio.label}`,
              description: ratio.hint,
            }))}
            value={output.aspectRatio}
            onChange={(value) => onChange({ aspectRatio: value })}
            renderVisual={(option) => <AspectGlyph ratio={option} />}
          />
        </section>

        <section className="field-block">
          <div className="field-block__head">
            <h3>
              <Icon name="monitor" size={16} /> Resolution
            </h3>
          </div>
          <SegmentedControl
            label="Resolution"
            value={output.resolution}
            onChange={(value) => onChange({ resolution: value })}
            options={RESOLUTIONS.map((res) => {
              const size = getFrameSize(output.aspectRatio, res.id)
              return { value: res.id, label: `${res.label} · ${size.width}×${size.height}` }
            })}
          />
        </section>

        <section className="field-block field-block--split">
          <div>
            <div className="field-block__head">
              <h3>Frame rate</h3>
            </div>
            <SegmentedControl label="Frame rate" value={30} onChange={() => {}} options={[{ value: 30, label: '30 FPS' }]} />
            <p className="muted small">More frame rates may be added later.</p>
          </div>
          <div>
            <div className="field-block__head">
              <h3>Format</h3>
            </div>
            <SegmentedControl label="Format" value="mp4" onChange={() => {}} options={[{ value: 'mp4', label: EXPORT_FORMAT.label }]} />
            <p className="muted small">
              {EXPORT_FORMAT.video} video with {EXPORT_FORMAT.audio} audio.
            </p>
          </div>
        </section>
      </div>

      {showSummary ? (
        <aside className="output-summary card">
          <span className="eyebrow">Output summary</span>
          <div className="output-summary__frame">
            <AspectGlyph ratio={ASPECT_RATIOS.find((r) => r.id === output.aspectRatio)} size={84} />
          </div>
          <dl className="info-list">
            <dt>Frame</dt>
            <dd>
              {frame.width} × {frame.height}
            </dd>
            <dt>Duration</dt>
            <dd>{Number.isFinite(duration) && !errors.duration ? formatDuration(duration) : '—'}</dd>
            <dt>Frames</dt>
            <dd>{errors.duration ? '—' : getFrameCount(duration).toLocaleString()}</dd>
            <dt>Avg. per photo</dt>
            <dd>{photoCount && !errors.duration ? `${formatSecondsShort(perPhoto)} (${photoCount} photos)` : 'Add photos to estimate'}</dd>
            <dt>Music</dt>
            <dd>
              {!musicSeconds
                ? 'No track yet'
                : musicSeconds + 0.05 < duration
                  ? `Too short (${formatDuration(musicSeconds)})`
                  : `Covers the video (${formatDuration(musicSeconds)})`}
            </dd>
          </dl>
          {photoCount && !errors.duration && perPhoto < 0.4 ? (
            <p className="field__error">Under 0.4 s per photo will look like flicker. Use fewer photos or a longer duration.</p>
          ) : null}
        </aside>
      ) : null}
    </div>
  )
}

export default function OutputStep({ project }) {
  return (
    <OutputFields
      output={project.output}
      showSummary
      photoCount={project.photos.length}
      musicSeconds={project.music?.duration ?? 0}
      onChange={(patch) => updateProject(project.id, (p) => ({ output: { ...p.output, ...patch } }))}
    />
  )
}
