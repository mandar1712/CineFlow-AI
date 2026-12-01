import Icon from '../../components/Icon.jsx'
import { useStore } from '../../hooks/useStore.js'
import { serverStore } from '../../services/serverStore.js'

/** Warns before an upload is attempted when the server reports FFmpeg/FFprobe missing. */
export default function MediaToolsNotice() {
  const { health } = useStore(serverStore)
  if (!health || (health.ffmpeg?.available && health.ffprobe?.available)) return null
  return (
    <div className="notice notice--danger" role="alert">
      <Icon name="alert" size={16} />
      <div className="notice__body">
        <strong>FFmpeg was not found, so media can’t be imported.</strong>
        Install FFmpeg, make sure <code>ffmpeg</code> and <code>ffprobe</code> are on PATH (or set FFMPEG_PATH and FFPROBE_PATH in
        .env), then use Re-check in Settings.
      </div>
    </div>
  )
}
