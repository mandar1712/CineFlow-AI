import { useState } from 'react'
import { PROJECT_DESCRIPTION_MAX, PROJECT_NAME_MAX, STYLES, SPEEDS, optionLabel } from '../../shared/constants.js'
import { BUILT_IN_TEMPLATES, findTemplate } from '../../shared/templates.js'
import { validateProjectName } from '../../shared/project.js'
import { useToast } from '../components/feedbackContext.js'
import Icon from '../components/Icon.jsx'
import { StepHeader } from '../features/workflow/StepChrome.jsx'
import StepRail from '../features/workflow/StepRail.jsx'
import { navigate } from '../hooks/useHashRoute.js'
import { useStore } from '../hooks/useStore.js'
import { presetsStore } from '../services/presetsStore.js'
import { createProjectRecord } from '../services/projectsStore.js'
import { ROUTES, projectPath } from '../utils/routes.js'

function initialSource(query, presets) {
  if (query.template && findTemplate(query.template)) return `template:${query.template}`
  if (query.preset && presets.some((p) => p.id === query.preset)) return `preset:${query.preset}`
  return 'blank'
}

export default function NewProjectPage({ query }) {
  const presets = useStore(presetsStore)
  const toast = useToast()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [source, setSource] = useState(() => initialSource(query, presets))
  const [submitted, setSubmitted] = useState(false)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState(null)
  const nameError = validateProjectName(name)

  const sources = [
    { id: 'blank', name: 'Blank project', detail: 'Uses your default settings' },
    ...BUILT_IN_TEMPLATES.map((t) => ({
      id: `template:${t.id}`,
      name: t.name,
      detail: `${optionLabel(STYLES, t.director.style)} · ${t.output.durationPreset}s · ${t.output.aspectRatio}`,
    })),
    ...presets.map((p) => ({
      id: `preset:${p.id}`,
      name: p.name,
      detail: `My preset · ${optionLabel(STYLES, p.director.style)} · ${optionLabel(SPEEDS, p.director.speed)}`,
    })),
  ]

  function resolveTemplate() {
    const [kind, id] = source.split(':')
    if (kind === 'template') return findTemplate(id)
    if (kind === 'preset') {
      const preset = presets.find((p) => p.id === id)
      return preset ? { id: null, director: preset.director } : null
    }
    return null
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setSubmitted(true)
    if (nameError || creating) return
    setCreating(true)
    setCreateError(null)
    try {
      const project = await createProjectRecord({ name: name.trim(), description: description.trim(), template: resolveTemplate() })
      toast(`Created “${project.name}”`)
      navigate(projectPath(project.id, 2), { replace: true })
    } catch (error) {
      setCreateError(error.message)
      setCreating(false)
    }
  }

  return (
    <div className="editor">
      <header className="editor__header">
        <a className="editor__crumb" href={`#${ROUTES.dashboard}`}>
          <Icon name="chevronLeft" size={15} />
          Dashboard
        </a>
        <span className="muted">/</span>
        <div className="editor__title">
          <h1>New project</h1>
        </div>
      </header>
      <div className="editor__body">
        <StepRail project={null} currentStep={1} />
        <section className="editor__content">
          <div className="editor__inner">
            <StepHeader stepNumber={1} />
            <form className="details-form" onSubmit={handleSubmit} noValidate>
              <label className="field">
                <span className="field__label">
                  Project name
                  <span className="field__hint">
                    {name.trim().length}/{PROJECT_NAME_MAX}
                  </span>
                </span>
                <input
                  className="input"
                  value={name}
                  maxLength={PROJECT_NAME_MAX}
                  placeholder="e.g. Goa Trip 2026"
                  autoFocus
                  aria-invalid={submitted && Boolean(nameError)}
                  onChange={(event) => setName(event.target.value)}
                />
                {submitted && nameError ? <span className="field__error">{nameError}</span> : null}
              </label>

              <label className="field">
                <span className="field__label">
                  Description
                  <span className="field__hint">Optional</span>
                </span>
                <textarea
                  className="textarea"
                  rows={3}
                  maxLength={PROJECT_DESCRIPTION_MAX}
                  placeholder="Who is this video for? Where will it be shared?"
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                />
              </label>

              <div className="field">
                <span className="field__label">
                  Start from
                  <span className="field__hint">Pre-fills style, director instructions and output format</span>
                </span>
                <div className="template-pick" role="radiogroup" aria-label="Start from">
                  {sources.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={source === item.id}
                      className="option-card"
                      onClick={() => setSource(item.id)}
                    >
                      <span className="option-card__title">{item.name}</span>
                      <span className="option-card__desc">{item.detail}</span>
                      <span className="option-card__check">
                        <Icon name="check" size={12} strokeWidth={2.4} />
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {createError ? (
                <div className="notice notice--danger" role="alert">
                  <Icon name="alert" size={16} />
                  <div className="notice__body">
                    <strong>The project could not be created.</strong>
                    {createError}
                  </div>
                </div>
              ) : null}

              <div className="step-footer">
                <span className="step-footer__hint">You can change every setting later.</span>
                <div className="step-footer__actions">
                  <a className="btn btn--ghost" href={`#${ROUTES.dashboard}`}>
                    Cancel
                  </a>
                  <button type="submit" className="btn btn--primary" disabled={creating}>
                    {creating ? <span className="spinner" /> : null}
                    {creating ? 'Creating…' : 'Create project'}
                    {creating ? null : <Icon name="arrowRight" size={16} />}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </section>
      </div>
    </div>
  )
}
