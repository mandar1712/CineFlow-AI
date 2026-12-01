import { useState } from 'react'
import { PROJECT_DESCRIPTION_MAX, PROJECT_NAME_MAX } from '../../../shared/constants.js'
import { findTemplate } from '../../../shared/templates.js'
import { validateProjectName } from '../../../shared/project.js'
import { updateProject } from '../../services/projectsStore.js'
import { formatRelativeTime } from '../../utils/format.js'
import { useClock } from '../../hooks/useClock.js'

/** Edits an existing project's name and description. Valid changes save immediately. */
export default function DetailsStep({ project }) {
  const [name, setName] = useState(project.name)
  const [syncedName, setSyncedName] = useState(project.name)
  const now = useClock()

  // If the project is renamed elsewhere (e.g. from the header), show the new name.
  if (project.name !== syncedName) {
    setSyncedName(project.name)
    if (project.name !== name.trim()) setName(project.name)
  }
  const nameError = validateProjectName(name)
  const template = project.templateId ? findTemplate(project.templateId) : null

  function handleNameChange(value) {
    setName(value)
    if (!validateProjectName(value)) updateProject(project.id, { name: value.trim() })
  }

  return (
    <div className="details-form">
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
          aria-invalid={Boolean(nameError)}
          onChange={(event) => handleNameChange(event.target.value)}
        />
        {nameError ? <span className="field__error">{nameError} The last valid name is kept.</span> : null}
      </label>

      <label className="field">
        <span className="field__label">
          Description
          <span className="field__hint">Optional</span>
        </span>
        <textarea
          className="textarea"
          rows={4}
          maxLength={PROJECT_DESCRIPTION_MAX}
          placeholder="Who is this video for? Where will it be shared?"
          value={project.description}
          onChange={(event) => updateProject(project.id, { description: event.target.value })}
        />
      </label>

      <div className="card card--pad">
        <div className="panel-title">
          <h3>Project info</h3>
        </div>
        <dl className="info-list">
          <dt>Created</dt>
          <dd>{formatRelativeTime(project.createdAt, now)}</dd>
          <dt>Last edited</dt>
          <dd>{formatRelativeTime(project.updatedAt, now)}</dd>
          <dt>Started from</dt>
          <dd>{template ? template.name : 'Blank project'}</dd>
          <dt>Storage</dt>
          <dd>Saved to the local project folder (settings, photo order, instructions and copies of your media).</dd>
        </dl>
      </div>
    </div>
  )
}
