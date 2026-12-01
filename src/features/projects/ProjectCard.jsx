import { ASPECT_RATIOS, STYLES, findOption, optionLabel } from '../../../shared/constants.js'
import { resolveDuration } from '../../../shared/output.js'
import Icon from '../../components/Icon.jsx'
import { thumbUrl } from '../../services/api.js'
import StatusBadge from '../../components/StatusBadge.jsx'
import { formatDuration, formatRelativeTime, pluralize } from '../../utils/format.js'
import { projectPath } from '../../utils/routes.js'

function Poster({ project }) {
  const thumbs = project.photos
    .filter((photo) => !photo.missing)
    .slice(0, 3)
    .map((photo) => thumbUrl(project.id, photo))
  if (thumbs.length === 0) {
    return (
      <div className={`project-card__poster style-swatch--${project.director.style}`}>
        <Icon name="film" size={26} />
      </div>
    )
  }
  return (
    <div className={`project-card__poster project-card__poster--photos project-card__poster--${thumbs.length}`}>
      {thumbs.map((url) => (
        <img key={url} src={url} alt="" loading="lazy" />
      ))}
    </div>
  )
}

export default function ProjectCard({ project, now, actions }) {
  const ratio = findOption(ASPECT_RATIOS, project.output.aspectRatio)
  const duration = resolveDuration(project.output)
  const href = `#${projectPath(project.id, project.currentStep)}`

  return (
    <article className="project-card">
      <a className="project-card__link" href={href} aria-label={`Open ${project.name}`}>
        <Poster project={project} />
      </a>
      <div className="project-card__body">
        <div className="project-card__title-row">
          <a className="project-card__title" href={href} title={project.name}>
            {project.name}
          </a>
          <StatusBadge project={project} />
        </div>
        <div className="project-card__meta">
          <span>
            <Icon name="image" size={13} /> {pluralize(project.photos.length, 'photo')}
          </span>
          <span>
            <Icon name="music" size={13} /> {project.music ? 'Music added' : 'No music'}
          </span>
          <span>
            <Icon name="clock" size={13} /> {Number.isFinite(duration) ? formatDuration(duration) : '—'} · {ratio?.id}
          </span>
        </div>
        <div className="project-card__footer">
          <span className="muted small">
            {optionLabel(STYLES, project.director.style)} · Edited {formatRelativeTime(project.updatedAt, now).toLowerCase()}
          </span>
          {actions ? (
            <span className="project-card__actions">
              <button type="button" className="icon-btn" aria-label={`Rename ${project.name}`} title="Rename" onClick={() => actions.rename(project)}>
                <Icon name="edit" size={15} />
              </button>
              <button type="button" className="icon-btn" aria-label={`Duplicate ${project.name}`} title="Duplicate" onClick={() => actions.duplicate(project)}>
                <Icon name="copy" size={15} />
              </button>
              <button
                type="button"
                className="icon-btn icon-btn--danger"
                aria-label={`Delete ${project.name}`}
                title="Delete"
                onClick={() => actions.remove(project)}
              >
                <Icon name="trash" size={15} />
              </button>
            </span>
          ) : null}
        </div>
      </div>
    </article>
  )
}
