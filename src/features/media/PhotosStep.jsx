import { useState } from 'react'
import { ASPECT_RATIOS, MIN_PHOTOS_FOR_PLAN, findOption } from '../../../shared/constants.js'
import { IMAGE_ACCEPT, MEDIA_LIMITS, isLowResolutionFor } from '../../../shared/media.js'
import { getFrameSize } from '../../../shared/output.js'
import { useDialogs, useToast } from '../../components/feedbackContext.js'
import EmptyState from '../../components/EmptyState.jsx'
import Icon from '../../components/Icon.jsx'
import SegmentedControl from '../../components/SegmentedControl.jsx'
import { thumbUrl } from '../../services/api.js'
import { removeMedia, updateProject } from '../../services/projectsStore.js'
import { moveItem } from '../../utils/array.js'
import { formatBytes, formatDimensions, pluralize } from '../../utils/format.js'
import DropZone, { FilePickerButton } from './DropZone.jsx'
import MediaToolsNotice from './MediaToolsNotice.jsx'
import { importPhotos } from './importPhotos.js'

function summarize(result) {
  const parts = []
  if (result.added) parts.push(`Added ${pluralize(result.added, 'photo')}`)
  if (result.relinked) parts.push(`re-linked ${pluralize(result.relinked, 'photo')}`)
  if (result.errors.length) parts.push(`${result.errors.length} skipped`)
  const text = parts.join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export default function PhotosStep({ project }) {
  const { confirm } = useDialogs()
  const toast = useToast()
  const [progress, setProgress] = useState(null)
  const [errors, setErrors] = useState([])
  const [view, setView] = useState('crop')
  const [drag, setDrag] = useState(null) // { from, over }
  const [removing, setRemoving] = useState(false)

  const photos = project.photos
  const frame = getFrameSize(project.output.aspectRatio, project.output.resolution)
  const ratio = findOption(ASPECT_RATIOS, project.output.aspectRatio)
  const missingIds = photos.filter((photo) => photo.missing).map((photo) => photo.id)
  const totalBytes = photos.reduce((sum, photo) => sum + photo.size, 0)
  const lowResCount = photos.filter((photo) => isLowResolutionFor(photo, frame)).length
  const busy = progress !== null || removing

  async function handleFiles(files) {
    if (busy) return
    setErrors([])
    setProgress({ done: 0, total: files.length, current: null })
    const result = await importPhotos(project.id, files, setProgress)
    setProgress(null)
    setErrors(result.errors)
    if (result.added || result.relinked) toast(summarize(result))
    else if (result.errors.length) toast('No photos were added. See the details below.', { tone: 'error' })
  }

  function reorder(from, to) {
    updateProject(project.id, (p) => ({ photos: moveItem(p.photos, from, to) }))
  }

  async function removeMany(ids) {
    setRemoving(true)
    let failed = 0
    for (const id of ids) {
      try {
        await removeMedia(project.id, id)
      } catch {
        failed += 1
      }
    }
    setRemoving(false)
    if (failed) toast(`${pluralize(failed, 'photo')} could not be removed. Is the local server running?`, { tone: 'error' })
    return ids.length - failed
  }

  async function removePhoto(photo) {
    if ((await removeMany([photo.id])) === 1) toast(`Removed ${photo.name}`, { tone: 'info' })
  }

  async function removeMissing() {
    const ok = await confirm({
      title: `Remove ${pluralize(missingIds.length, 'missing photo')}?`,
      message: 'Their files are no longer in the project folder. This removes the entries from the project.',
      confirmLabel: 'Remove',
      tone: 'danger',
    })
    if (!ok) return
    await removeMany(missingIds)
  }

  async function clearAll() {
    const ok = await confirm({
      title: 'Remove all photos?',
      message: `This removes ${pluralize(photos.length, 'photo')} and their copies in the project folder. Your original files are not affected.`,
      confirmLabel: 'Remove all',
      tone: 'danger',
    })
    if (!ok) return
    const removed = await removeMany(photos.map((photo) => photo.id))
    if (removed) toast(`Removed ${pluralize(removed, 'photo')}`, { tone: 'info' })
  }

  function sortByName() {
    updateProject(project.id, (p) => ({
      photos: [...p.photos].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })),
    }))
  }

  function reverseOrder() {
    updateProject(project.id, (p) => ({ photos: [...p.photos].reverse() }))
  }

  return (
    <div className="media-step">
      <MediaToolsNotice />
      {missingIds.length > 0 ? (
        <div className="notice notice--warn">
          <Icon name="alert" size={16} />
          <div className="notice__body">
            <strong>{pluralize(missingIds.length, 'photo')} {missingIds.length === 1 ? 'is' : 'are'} missing from the project folder.</strong>
            The stored copy was moved or deleted, or the project was created before media was saved to disk. Drop the same
            files again and they will be re-linked in their current positions.
          </div>
          <button type="button" className="btn btn--sm" onClick={removeMissing}>
            Remove missing
          </button>
        </div>
      ) : null}

      <DropZone
        accept={IMAGE_ACCEPT}
        multiple
        onFiles={handleFiles}
        disabled={busy}
        icon="image"
        compact={photos.length > 0}
        title={photos.length ? 'Add more photos' : 'Drop photos here or click to browse'}
        hint={`JPG, PNG or WebP · up to ${MEDIA_LIMITS.maxPhotosPerProject} photos · 40 MB each · copied into the project folder`}
      />

      {progress ? (
        <div className="import-progress" role="status">
          <div className="import-progress__row">
            <span className="spinner" />
            <span>
              Processing {Math.min(progress.done + 1, progress.total)} of {progress.total}
              {progress.current ? <span className="muted"> · {progress.current}</span> : null}
            </span>
          </div>
          <div className="progress">
            <div className="progress__bar" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
          </div>
        </div>
      ) : null}

      {errors.length > 0 ? (
        <div className="notice notice--danger">
          <Icon name="alert" size={16} />
          <div className="notice__body">
            <strong>{pluralize(errors.length, 'file')} could not be added</strong>
            <ul className="error-list">
              {errors.map((error, index) => (
                <li key={`${error.name}-${index}`}>
                  <span className="mono">{error.name}</span> — {error.message}
                </li>
              ))}
            </ul>
          </div>
          <button type="button" className="icon-btn" aria-label="Dismiss errors" onClick={() => setErrors([])}>
            <Icon name="x" size={14} />
          </button>
        </div>
      ) : null}

      {photos.length === 0 ? (
        <EmptyState icon="image" title="No photos yet">
          Add at least {MIN_PHOTOS_FOR_PLAN} photos. Each one is copied into the project folder, checked with FFprobe and shown as a
          small thumbnail to keep memory use low.
        </EmptyState>
      ) : (
        <>
          <div className="media-toolbar">
            <div className="media-toolbar__stats">
              <strong>{pluralize(photos.length, 'photo')}</strong>
              <span className="muted">{formatBytes(totalBytes)}</span>
              {lowResCount > 0 ? (
                <span className="badge badge--warn" title={`Smaller than the ${frame.width}×${frame.height} output frame`}>
                  {lowResCount} low resolution
                </span>
              ) : null}
            </div>
            <div className="media-toolbar__actions">
              <SegmentedControl
                label="Thumbnail view"
                value={view}
                onChange={setView}
                options={[
                  { value: 'crop', label: `${ratio?.id ?? ''} crop`, title: 'Approximate centre crop for the output frame' },
                  { value: 'full', label: 'Full photo' },
                ]}
              />
              <button type="button" className="btn btn--sm btn--ghost" onClick={sortByName} disabled={busy}>
                <Icon name="sort" size={15} />
                Sort by name
              </button>
              <button type="button" className="btn btn--sm btn--ghost" onClick={reverseOrder} disabled={busy}>
                <Icon name="refresh" size={15} />
                Reverse
              </button>
              <FilePickerButton accept={IMAGE_ACCEPT} multiple onFiles={handleFiles} className="btn btn--sm" disabled={busy}>
                <Icon name="plus" size={15} />
                Add
              </FilePickerButton>
              <button type="button" className="btn btn--sm btn--ghost" onClick={clearAll} disabled={busy}>
                <Icon name="trash" size={15} />
                Clear
              </button>
            </div>
          </div>

          <p className="muted small">Drag photos to change their order, or use the arrow buttons. This order is the story order the planner will follow.</p>

          <ol className={`photo-grid photo-grid--${view}`} style={{ '--frame-ratio': ratio ? `${ratio.w} / ${ratio.h}` : '1' }}>
            {photos.map((photo, index) => {
              const lowRes = isLowResolutionFor(photo, frame)
              const isDragging = drag?.from === index
              const isOver = drag && drag.over === index && drag.from !== index
              return (
                <li
                  key={photo.id}
                  className={`photo-tile ${isDragging ? 'photo-tile--dragging' : ''} ${isOver ? 'photo-tile--over' : ''} ${photo.missing ? 'photo-tile--missing' : ''}`}
                  draggable={!busy}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('text/plain', photo.id)
                    setDrag({ from: index, over: index })
                  }}
                  onDragOver={(event) => {
                    if (!drag) return
                    event.preventDefault()
                    if (drag.over !== index) setDrag({ ...drag, over: index })
                  }}
                  onDrop={(event) => {
                    if (!drag) return
                    event.preventDefault()
                    reorder(drag.from, index)
                    setDrag(null)
                  }}
                  onDragEnd={() => setDrag(null)}
                >
                  <div className="photo-tile__frame">
                    {!photo.missing ? (
                      <img src={thumbUrl(project.id, photo)} alt={photo.name} draggable={false} loading="lazy" />
                    ) : (
                      <div className="photo-tile__placeholder">
                        <Icon name="image" size={22} />
                        <span>File missing</span>
                      </div>
                    )}
                    <span className="photo-tile__index">{index + 1}</span>
                    {lowRes ? <span className="photo-tile__flag badge badge--warn">Low res</span> : null}
                  </div>
                  <div className="photo-tile__meta">
                    <span className="photo-tile__name" title={photo.name}>
                      {photo.name}
                    </span>
                    <span className="photo-tile__dims">{formatDimensions(photo.width, photo.height)}</span>
                  </div>
                  <div className="photo-tile__actions">
                    <span className="photo-tile__grip" aria-hidden="true">
                      <Icon name="grip" size={15} />
                    </span>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Move ${photo.name} earlier`}
                      disabled={index === 0 || busy}
                      onClick={() => reorder(index, index - 1)}
                    >
                      <Icon name="chevronLeft" size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Move ${photo.name} later`}
                      disabled={index === photos.length - 1 || busy}
                      onClick={() => reorder(index, index + 1)}
                    >
                      <Icon name="chevronRight" size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn--danger"
                      aria-label={`Remove ${photo.name}`}
                      disabled={busy}
                      onClick={() => removePhoto(photo)}
                    >
                      <Icon name="trash" size={15} />
                    </button>
                  </div>
                </li>
              )
            })}
          </ol>
        </>
      )}
    </div>
  )
}
