import { useState } from 'react'
import { AUDIO_ACCEPT } from '../../../shared/media.js'
import { resolveDuration } from '../../../shared/output.js'
import { useDialogs, useToast } from '../../components/feedbackContext.js'
import Icon from '../../components/Icon.jsx'
import { mediaFileUrl } from '../../services/api.js'
import { removeMedia, uploadMedia } from '../../services/projectsStore.js'
import { formatBytes, formatDuration } from '../../utils/format.js'
import { preflight } from './preflight.js'
import AudioPlayer from './AudioPlayer.jsx'
import DropZone, { FilePickerButton } from './DropZone.jsx'
import MediaToolsNotice from './MediaToolsNotice.jsx'
import MusicAnalysis from './MusicAnalysis.jsx'
import { usedWindow } from './musicWindow.js'

function DurationFit({ trackSeconds, videoSeconds }) {
  if (!Number.isFinite(videoSeconds) || !trackSeconds) return null
  if (trackSeconds + 0.05 < videoSeconds) {
    return (
      <div className="notice notice--warn">
        <Icon name="alert" size={16} />
        <div className="notice__body">
          <strong>The track is shorter than the video.</strong>
          The music lasts {formatDuration(trackSeconds)} but the video is set to {formatDuration(videoSeconds)}. Shorten the
          video in Step 4 or choose a longer track. Looping is not supported yet.
        </div>
      </div>
    )
  }
  return (
    <div className="notice notice--info">
      <Icon name="info" size={16} />
      <div className="notice__body">
        {formatDuration(videoSeconds)} of the track is used (highlighted in the player and on the waveform below). To start later in the
        song, tell the AI Director, for example “start the music at 0:20”.
      </div>
    </div>
  )
}

export default function MusicStep({ project }) {
  const { confirm } = useDialogs()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const music = project.music
  const fileAvailable = Boolean(music) && !music.missing
  const videoSeconds = resolveDuration(project.output)

  async function handleFiles(files) {
    const file = files[0]
    if (!file || busy) return
    setError(null)
    setBusy(true)
    try {
      const problem = await preflight(file, 'music')
      if (problem) throw new Error(problem)
      const result = await uploadMedia(project.id, 'music', file)
      toast(result.relinked ? 'Music file re-linked' : result.replaced ? `Replaced music with ${file.name}` : `Added ${file.name}`)
    } catch (err) {
      setError({ name: file.name, message: err?.message || 'The file could not be read.' })
    } finally {
      setBusy(false)
    }
  }

  async function removeMusic() {
    const ok = await confirm({
      title: 'Remove music?',
      message: `${music.name} and its copy in the project folder will be removed. Your original file is not affected.`,
      confirmLabel: 'Remove',
      tone: 'danger',
    })
    if (!ok) return
    setBusy(true)
    try {
      await removeMedia(project.id, music.id)
    } catch (err) {
      toast(err.message, { tone: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="media-step">
      <MediaToolsNotice />
      {error ? (
        <div className="notice notice--danger" role="alert">
          <Icon name="alert" size={16} />
          <div className="notice__body">
            <strong>{error.name} could not be added</strong>
            {error.message}
          </div>
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setError(null)}>
            <Icon name="x" size={14} />
          </button>
        </div>
      ) : null}

      {!music ? (
        <DropZone
          accept={AUDIO_ACCEPT}
          onFiles={handleFiles}
          disabled={busy}
          icon="music"
          title={busy ? 'Importing and checking the track…' : 'Drop a music track here or click to browse'}
          hint="MP3, WAV, M4A, AAC, OGG, Opus or FLAC · up to 200 MB"
        />
      ) : (
        <div className="music-card card">
          <div className="music-card__head">
            <span className="music-card__icon">
              <Icon name="music" size={22} />
            </span>
            <div className="music-card__info">
              <span className="music-card__name" title={music.name}>
                {music.name}
              </span>
              <span className="muted small">
                {music.format} · {formatBytes(music.size)} · {formatDuration(music.duration)}
              </span>
            </div>
            <div className="music-card__actions">
              <FilePickerButton accept={AUDIO_ACCEPT} onFiles={handleFiles} className="btn btn--sm" disabled={busy}>
                {busy ? <span className="spinner" /> : <Icon name="refresh" size={15} />}
                Replace
              </FilePickerButton>
              <button type="button" className="btn btn--sm btn--ghost" onClick={removeMusic} disabled={busy}>
                <Icon name="trash" size={15} />
                Remove
              </button>
            </div>
          </div>
          {fileAvailable ? (
            <AudioPlayer key={music.id + (music.hash ?? '')} src={mediaFileUrl(project.id, music)} duration={music.duration} usedStart={usedWindow(project, music.duration).start} usedSeconds={videoSeconds} />
          ) : (
            <div className="music-card__missing">
              <div className="notice notice--warn">
                <Icon name="alert" size={16} />
                <div className="notice__body">
                  <strong>The music file is missing from the project folder.</strong>
                  It was moved or deleted, or the project was created before media was saved to disk. Choose the same file to
                  re-link it.
                </div>
              </div>
              <DropZone
                accept={AUDIO_ACCEPT}
                onFiles={handleFiles}
                disabled={busy}
                compact
                icon="music"
                title={`Re-add ${music.name}`}
                hint="Drop the file or click to browse"
              />
            </div>
          )}
        </div>
      )}

      {music ? <DurationFit trackSeconds={music.duration} videoSeconds={videoSeconds} /> : null}

      <MusicAnalysis project={project} />
    </div>
  )
}
