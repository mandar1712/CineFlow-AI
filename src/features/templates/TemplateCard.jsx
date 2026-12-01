import { SPEEDS, STYLES, SYNC_MODES, TRANSITIONS, optionLabel } from '../../../shared/constants.js'
import Icon from '../../components/Icon.jsx'

/** Card for a built-in template or a user preset. */
export default function TemplateCard({ name, tagline, director, output, palette, onUse, onDelete, compact = false }) {
  const [from, to] = palette ?? ['#1b1b20', '#3a3a42']
  return (
    <article className={`template-card ${compact ? 'template-card--compact' : ''}`}>
      <div className="template-card__poster" style={{ '--tpl-from': from, '--tpl-to': to }}>
        <span className="template-card__style">{optionLabel(STYLES, director.style)}</span>
        {output ? (
          <span className="template-card__format">
            {output.durationPreset}s · {output.aspectRatio}
          </span>
        ) : null}
      </div>
      <div className="template-card__body">
        <h3>{name}</h3>
        {tagline ? <p className="template-card__tagline">{tagline}</p> : null}
        <div className="template-card__tags">
          <span className="badge">{optionLabel(SPEEDS, director.speed)}</span>
          <span className="badge">{optionLabel(TRANSITIONS, director.transitions)}</span>
          {!compact ? <span className="badge">{optionLabel(SYNC_MODES, director.syncMode)}</span> : null}
        </div>
        {!compact && director.instructions ? <blockquote className="template-card__quote">“{director.instructions}”</blockquote> : null}
        <div className="template-card__actions">
          <button type="button" className="btn btn--sm btn--primary" onClick={onUse}>
            Use template
            <Icon name="arrowRight" size={14} />
          </button>
          {onDelete ? (
            <button type="button" className="btn btn--sm btn--ghost" onClick={onDelete}>
              <Icon name="trash" size={14} />
              Delete
            </button>
          ) : null}
        </div>
      </div>
    </article>
  )
}
