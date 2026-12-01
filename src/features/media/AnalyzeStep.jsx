import { ASPECT_RATIOS, findOption } from '../../../shared/constants.js'
import { isLowResolutionFor } from '../../../shared/media.js'
import { getFrameSize } from '../../../shared/output.js'
import Icon from '../../components/Icon.jsx'
import { thumbUrl } from '../../services/api.js'
import { pluralize } from '../../utils/format.js'
import MusicAnalysis from './MusicAnalysis.jsx'

/** Share of a photo's width (or height) that stays visible when cropped to fill the frame. */
function visibleShare(photo, frame) {
  if (!photo.width || !photo.height) return 1
  const photoRatio = photo.width / photo.height
  const frameRatio = frame.width / frame.height
  return photoRatio > frameRatio ? frameRatio / photoRatio : photoRatio / frameRatio
}

function PhotoCheck({ project, title, detail, photos, tone = 'warn' }) {
  return (
    <div className="photo-check">
      <div className="photo-check__head">
        <span className={`badge badge--${photos.length ? tone : 'ok'}`}>{photos.length ? pluralize(photos.length, 'photo') : 'None'}</span>
        <strong>{title}</strong>
      </div>
      {photos.length ? (
        <>
          <span className="muted small">{detail}</span>
          <div className="photo-check__thumbs">
            {photos.slice(0, 12).map((photo) =>
              photo.missing ? (
                <span key={photo.id} className="badge badge--warn" title={photo.name}>
                  {photo.name}
                </span>
              ) : (
                <img key={photo.id} src={thumbUrl(project.id, photo)} alt={photo.name} title={photo.name} loading="lazy" />
              ),
            )}
            {photos.length > 12 ? <span className="muted small">+{photos.length - 12} more</span> : null}
          </div>
        </>
      ) : null}
    </div>
  )
}

export default function AnalyzeStep({ project, onNavigate }) {
  const frame = getFrameSize(project.output.aspectRatio, project.output.resolution)
  const ratio = findOption(ASPECT_RATIOS, project.output.aspectRatio)
  const available = project.photos.filter((p) => !p.missing)
  const missing = project.photos.filter((p) => p.missing)
  const lowRes = available.filter((p) => isLowResolutionFor(p, frame))
  const heavyCrop = available.filter((p) => visibleShare(p, frame) < 0.6)

  return (
    <div className="media-step">
      <MusicAnalysis project={project} />

      <section className="card card--pad">
        <div className="panel-title">
          <h3>
            <Icon name="image" size={16} /> Photo checks
          </h3>
          <span className="muted small">
            For a {ratio?.id} video at {frame.width}×{frame.height}
          </span>
        </div>
        {project.photos.length === 0 ? (
          <p className="muted small">No photos yet.</p>
        ) : (
          <div className="photo-checks">
            <PhotoCheck
              project={project}
              title="Missing from the project folder"
              detail="Re-add these files in Step 2 or remove them; missing photos are skipped by the planner."
              photos={missing}
              tone="danger"
            />
            <PhotoCheck
              project={project}
              title="Lower resolution than the output"
              detail="These will be enlarged more than 1.25× and may look soft."
              photos={lowRes}
            />
            <PhotoCheck
              project={project}
              title="Heavily cropped by the aspect ratio"
              detail={`Less than 60% of these photos fits a ${ratio?.id} frame; the edges will be cut off. Motion keeps the whole frame filled.`}
              photos={heavyCrop}
            />
          </div>
        )}
        <div className="step-inline-actions">
          <button type="button" className="btn btn--sm btn--ghost" onClick={() => onNavigate(2)}>
            <Icon name="image" size={14} />
            Manage photos
          </button>
          <button type="button" className="btn btn--sm btn--ghost" onClick={() => onNavigate(4)}>
            <Icon name="ratio" size={14} />
            Change aspect ratio
          </button>
        </div>
      </section>
    </div>
  )
}
