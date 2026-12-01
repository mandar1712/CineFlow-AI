import { DURATION_PRESETS, ASPECT_RATIOS, INSTRUCTIONS_MAX, SPEEDS, STYLES, TRANSITIONS, optionLabel } from '../../../shared/constants.js'
import { BUILT_IN_TEMPLATES } from '../../../shared/templates.js'
import { useDialogs, useToast } from '../../components/feedbackContext.js'
import Icon from '../../components/Icon.jsx'
import { useStore } from '../../hooks/useStore.js'
import { presetsStore, savePreset, validatePresetName } from '../../services/presetsStore.js'
import { updateProject } from '../../services/projectsStore.js'
import InterpretationPanel from './InterpretationPanel.jsx'

const EXAMPLES = [
  'Start slowly, then create a powerful beat drop with fast photo transitions.',
  'Open with a slow fade from black and hold the first photo for 3 seconds.',
  'Build up gradually and put the drop at around 0:15.',
  'Use slow zooms before the drop and quick slides after it.',
  "Add the title 'Summer 2026' at the start.",
  'End with a slow fade out on the last photo.',
]

const UNDERSTANDS = [
  { label: 'Opening mood', example: '“start slowly”, “open with a fade from black”' },
  { label: 'Build-up', example: '“build gradually”, “increase the pace”' },
  { label: 'Beat drop timing', example: '“drop at 0:15”, “drop halfway”' },
  { label: 'Fast and slow sections', example: '“fast cuts after the drop”' },
  { label: 'Transitions', example: '“crossfades”, “quick slides”' },
  { label: 'Motion', example: '“slow zooms”, “Ken Burns pans”' },
  { label: 'Ending style', example: '“fade out”, “hold the last photo”' },
  { label: 'Timestamps & durations', example: '“first 5 seconds”, “last 10 seconds”, “each photo for 2 seconds”' },
  { label: 'Text overlays', example: '“add the title "Summer 2026" at the start”' },
  { label: 'Look', example: '“black and white”, “vibrant”, “letterbox”, “high contrast”' },
  { label: 'Music', example: '“start the music at 0:20”, “fade the music out”, “cut on the beat”' },
]

function ConfigSelect({ label, value, options, onChange }) {
  return (
    <label className="console-select">
      <span className="eyebrow">{label}</span>
      <select className="select" value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

export default function DirectorStep({ project, onNavigate }) {
  const { confirm, prompt } = useDialogs()
  const toast = useToast()
  const presets = useStore(presetsStore)
  const { director, output } = project
  const instructions = director.instructions

  const setDirector = (patch) => updateProject(project.id, (p) => ({ director: { ...p.director, ...patch } }))
  const setOutput = (patch) => updateProject(project.id, (p) => ({ output: { ...p.output, ...patch } }))

  const durationOptions = DURATION_PRESETS.map((s) => ({ value: String(s), label: `${s} seconds` }))
  if (output.durationPreset === 'custom') {
    durationOptions.push({ value: 'custom', label: `Custom · ${output.customDuration}s` })
  }

  function addExample(text) {
    const current = instructions.trim()
    const next = current ? `${current} ${text}` : text
    setDirector({ instructions: next.slice(0, INSTRUCTIONS_MAX) })
  }

  async function applyPreset(value) {
    if (!value) return
    const [kind, id] = value.split(':')
    const source =
      kind === 'template'
        ? BUILT_IN_TEMPLATES.find((t) => t.id === id)
        : presets.find((p) => p.id === id)
    if (!source) return
    const next = source.director
    if (instructions.trim() && instructions.trim() !== next.instructions.trim()) {
      const ok = await confirm({
        title: `Apply “${source.name}”?`,
        message: 'This replaces your current style settings and instructions.',
        confirmLabel: 'Apply preset',
      })
      if (!ok) return
    }
    setDirector({
      style: next.style,
      speed: next.speed,
      transitions: next.transitions,
      syncMode: next.syncMode,
      instructions: next.instructions,
    })
    toast(`Applied ${source.name}`)
  }

  async function handleSavePreset() {
    const name = await prompt({
      title: 'Save as preset',
      message: 'Saves the style, speed, transitions, sync mode and instructions so you can reuse them in other projects.',
      label: 'Preset name',
      defaultValue: `${optionLabel(STYLES, director.style)} · ${optionLabel(SPEEDS, director.speed)}`,
      confirmLabel: 'Save preset',
      validate: (value) => validatePresetName(value, presetsStore.getState()),
    })
    if (!name) return
    savePreset(name, director)
    toast(`Saved preset “${name}”`)
  }

  return (
    <div className="director">
      <section className="console card">
        <div className="console__config">
          <ConfigSelect
            label="Style"
            value={director.style}
            options={STYLES.map((o) => ({ value: o.id, label: o.label }))}
            onChange={(style) => setDirector({ style })}
          />
          <ConfigSelect
            label="Speed"
            value={director.speed}
            options={SPEEDS.map((o) => ({ value: o.id, label: o.label }))}
            onChange={(speed) => setDirector({ speed })}
          />
          <ConfigSelect
            label="Transitions"
            value={director.transitions}
            options={TRANSITIONS.map((o) => ({ value: o.id, label: o.label }))}
            onChange={(transitions) => setDirector({ transitions })}
          />
          <ConfigSelect
            label="Duration"
            value={String(output.durationPreset)}
            options={durationOptions}
            onChange={(value) => setOutput({ durationPreset: value === 'custom' ? 'custom' : Number(value) })}
          />
          <ConfigSelect
            label="Aspect ratio"
            value={output.aspectRatio}
            options={ASPECT_RATIOS.map((o) => ({ value: o.id, label: `${o.id} ${o.label}` }))}
            onChange={(aspectRatio) => setOutput({ aspectRatio })}
          />
        </div>

        <div className="console__prompt">
          <label className="field">
            <span className="field__label">
              <span className="console__label">
                <Icon name="wand" size={16} /> Director instructions
              </span>
              <span className="field__hint">
                {instructions.length}/{INSTRUCTIONS_MAX}
              </span>
            </span>
            <textarea
              className="textarea console__textarea"
              rows={7}
              maxLength={INSTRUCTIONS_MAX}
              placeholder="Describe your edit. For example: Start slowly, then create a powerful beat drop with fast photo transitions."
              value={instructions}
              onChange={(event) => setDirector({ instructions: event.target.value })}
            />
          </label>
          <div className="console__examples">
            <span className="muted small">Add an example:</span>
            {EXAMPLES.filter((text) => !instructions.includes(text)).map((text) => (
              <button key={text} type="button" className="chip" onClick={() => addExample(text)} title={text}>
                <Icon name="plus" size={12} />
                {text.length > 44 ? `${text.slice(0, 42)}…` : text}
              </button>
            ))}
          </div>
        </div>

        <div className="console__footer">
          <label className="console-select console-select--inline">
            <span className="muted small">Apply preset</span>
            <select className="select" value="" onChange={(event) => applyPreset(event.target.value)}>
              <option value="">Choose…</option>
              <optgroup label="Built-in templates">
                {BUILT_IN_TEMPLATES.map((t) => (
                  <option key={t.id} value={`template:${t.id}`}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
              {presets.length ? (
                <optgroup label="My presets">
                  {presets.map((p) => (
                    <option key={p.id} value={`preset:${p.id}`}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
          </label>
          <div className="console__footer-actions">
            {instructions ? (
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setDirector({ instructions: '' })}>
                Clear text
              </button>
            ) : null}
            <button type="button" className="btn btn--sm" onClick={handleSavePreset}>
              <Icon name="bookmark" size={15} />
              Save as preset
            </button>
          </div>
        </div>
      </section>

      <aside className="director__aside">
        <InterpretationPanel project={project} />
        <section className="card card--pad">
          <div className="panel-title">
            <h3>How it works</h3>
            <span className="badge">Rule-based · no API key</span>
          </div>
          <p className="small">
            The Director reads each sentence with a fixed set of rules, right here on your computer. Anything it can’t do or finds
            unclear is listed above instead of being silently ignored. Generate the timeline in Step 8, then fine-tune it there.
          </p>
          <button type="button" className="btn btn--primary btn--sm" style={{ marginTop: 12 }} onClick={() => onNavigate(8)}>
            <Icon name="timeline" size={15} />
            Go to editing plan
          </button>
        </section>
        <section className="card card--pad">
          <div className="panel-title">
            <h3>What you can ask for</h3>
          </div>
          <ul className="understands">
            {UNDERSTANDS.map((item) => (
              <li key={item.label}>
                <span className="understands__label">{item.label}</span>
                <span className="understands__example">{item.example}</span>
              </li>
            ))}
          </ul>
        </section>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => onNavigate(5)}>
          <Icon name="sliders" size={15} />
          Edit sync mode and style details
        </button>
      </aside>
    </div>
  )
}
