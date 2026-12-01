import { useRef, useState } from 'react'
import Icon from '../../components/Icon.jsx'
import { formatDuration } from '../../utils/format.js'

/**
 * Compact audio player. `usedStart`/`usedSeconds` highlight the part of the track that fits
 * the video duration.
 */
export default function AudioPlayer({ src, duration, usedStart = 0, usedSeconds }) {
  const audioRef = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [current, setCurrent] = useState(0)
  const [error, setError] = useState(null)
  const total = Number.isFinite(duration) && duration > 0 ? duration : 0
  const usedLeft = total ? Math.min(100, (usedStart / total) * 100) : 0
  const usedPercent = total ? Math.min(100 - usedLeft, (usedSeconds / total) * 100) : 0
  const playedPercent = total ? Math.min(100, (current / total) * 100) : 0

  function toggle() {
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) {
      audio.play().catch(() => setError('Playback failed. The browser may not support this codec.'))
    } else {
      audio.pause()
    }
  }

  function seek(value) {
    const audio = audioRef.current
    if (!audio) return
    audio.currentTime = Number(value)
    setCurrent(Number(value))
  }

  return (
    <div className="player">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
        onError={() => setError('This file could not be played in the browser.')}
      />
      <button type="button" className="player__toggle" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} disabled={Boolean(error)}>
        <Icon name={playing ? 'pause' : 'play'} size={18} strokeWidth={2.2} />
      </button>
      <div className="player__track">
        <div className="player__bar">
          <div className="player__used" style={{ left: `${usedLeft}%`, width: `${usedPercent}%` }} />
          <div className="player__played" style={{ width: `${playedPercent}%` }} />
          <input
            className="player__seek"
            type="range"
            min={0}
            max={total || 1}
            step={0.1}
            value={current}
            aria-label="Seek"
            onChange={(event) => seek(event.target.value)}
          />
        </div>
        <div className="player__times">
          <span>{formatDuration(current)}</span>
          {error ? <span className="player__error">{error}</span> : null}
          <span>{formatDuration(total)}</span>
        </div>
      </div>
    </div>
  )
}
