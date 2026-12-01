import { useEffect, useMemo } from 'react'
import { formatTimecode } from '../../../shared/director/index.js'
import Icon from '../../components/Icon.jsx'
import { useStore } from '../../hooks/useStore.js'
import { analysisStore, getAnalysisEntry, loadAnalysis, runAnalysis } from '../../services/analysisStore.js'
import { usedWindow } from './musicWindow.js'

const LEVEL_LABEL = { low: 'Quiet', medium: 'Medium', high: 'Loud' }

function Waveform({ analysis, window }) {
  const D = analysis.duration
  const x = (t) => (t / D) * 1000
  const peaks = analysis.waveform.peaks
  const wave = useMemo(() => {
    const step = 1000 / peaks.length
    return peaks.map((p, i) => `M${(i * step).toFixed(1)} ${(50 - p * 44).toFixed(1)}V${(50 + p * 44).toFixed(1)}`).join('')
  }, [peaks])
  const energy = useMemo(() => {
    const values = analysis.energy.values
    const step = 1000 / values.length
    return `M0 100 ${values.map((v, i) => `L${(i * step + step / 2).toFixed(1)} ${(100 - v * 92).toFixed(1)}`).join(' ')} L1000 100 Z`
  }, [analysis.energy.values])
  const drop = analysis.dropCandidates?.[0]
  return (
    <div className="waveform">
      <svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img" aria-label="Waveform with energy curve and beat markers">
        <path d={energy} className="waveform__energy" />
        <path d={wave} className="waveform__peaks" />
        {analysis.beatsReliable
          ? analysis.beats.map((b) => <line key={b} x1={x(b)} x2={x(b)} y1={92} y2={100} className="waveform__beat" />)
          : null}
        {window ? (
          <>
            <rect x={0} y={0} width={x(window.start)} height={100} className="waveform__outside" />
            <rect x={x(window.end)} y={0} width={1000 - x(window.end)} height={100} className="waveform__outside" />
            <rect x={x(window.start)} y={0.5} width={x(window.end) - x(window.start)} height={99} className="waveform__window" />
          </>
        ) : null}
        {drop ? <line x1={x(drop.time)} x2={x(drop.time)} y1={0} y2={100} className="waveform__drop" /> : null}
      </svg>
      <div className="waveform__axis">
        <span>0:00</span>
        {drop ? (
          <span className="waveform__drop-label" style={{ left: `${(drop.time / D) * 100}%` }}>
            Likely drop
          </span>
        ) : null}
        <span>{formatTimecode(D)}</span>
      </div>
    </div>
  )
}

/** Music analysis card: status, waveform, tempo, beats, energy and likely drop. */
export default function MusicAnalysis({ project }) {
  const snapshot = useStore(analysisStore)
  const entry = getAnalysisEntry(snapshot, project.id)
  const music = project.music && !project.music.missing ? project.music : null
  const musicId = music?.id ?? null

  useEffect(() => {
    if (musicId) loadAnalysis(project.id, musicId)
  }, [project.id, musicId])

  // Analyse automatically the first time a track has no analysis.
  useEffect(() => {
    if (musicId && entry.musicId === musicId && entry.status === 'none' && !entry.running && !entry.error) {
      runAnalysis(project.id, musicId)
    }
  }, [project.id, musicId, entry.musicId, entry.status, entry.running, entry.error])

  const analysis = entry.analysis && entry.analysis.musicId === musicId ? entry.analysis : null
  const window = analysis ? usedWindow(project, analysis.duration) : null
  const running = entry.running || (entry.status === 'none' && !entry.error) || entry.status === 'loading'

  let badge = <span className="badge">Not analysed</span>
  if (running) badge = <span className="badge"><span className="spinner spinner--sm" /> Analysing…</span>
  else if (analysis?.beatsReliable) badge = <span className="badge badge--ok">Beat detected · {analysis.tempo.label} confidence</span>
  else if (analysis) badge = <span className="badge badge--warn">Beat unclear</span>

  return (
    <section className="card card--pad analysis-card">
      <div className="panel-title">
        <h3>
          <Icon name="pulse" size={16} /> Music analysis
        </h3>
        {badge}
      </div>

      {!music ? (
        <p className="muted small">Add a music track to analyse its tempo, beats and energy.</p>
      ) : entry.error && !analysis ? (
        <div className="notice notice--danger" role="alert">
          <Icon name="alert" size={16} />
          <div className="notice__body">
            <strong>The music could not be analysed.</strong>
            {entry.error}
          </div>
          <button type="button" className="btn btn--sm" onClick={() => runAnalysis(project.id, musicId, { force: true })}>
            Retry
          </button>
        </div>
      ) : !analysis ? (
        <p className="muted small">Reading the track to estimate its tempo, find the beats and measure its energy…</p>
      ) : (
        <>
          <Waveform analysis={analysis} window={window} />
          <div className="analysis-card__grid">
            <div>
              <span className="eyebrow">Tempo</span>
              <p>{analysis.tempo ? `≈ ${Math.round(analysis.tempo.bpm)} BPM` : 'Not detected'}</p>
              <span className="muted small">Estimate{analysis.tempo ? ` · ${analysis.tempo.label} confidence` : ''}</span>
            </div>
            <div>
              <span className="eyebrow">Beats</span>
              <p>{analysis.beatsReliable ? `${analysis.beats.length} beats` : 'Not usable'}</p>
              <span className="muted small">{analysis.beatsReliable ? 'Approximate positions' : 'Pulse too unclear to follow'}</span>
            </div>
            <div>
              <span className="eyebrow">Likely drop</span>
              <p>{analysis.dropCandidates?.length ? `≈ ${formatTimecode(analysis.dropCandidates[0].time)}` : 'None found'}</p>
              <span className="muted small">Biggest rise in energy</span>
            </div>
            <div>
              <span className="eyebrow">Used in the video</span>
              <p>
                {formatTimecode(window.start)} – {formatTimecode(window.end)}
              </p>
              <span className="muted small">Highlighted on the waveform</span>
            </div>
          </div>
          <div className="analysis-card__sections">
            {analysis.sections.map((s) => (
              <span key={`${s.start}-${s.level}`} className={`energy-chip energy-chip--${s.level}`}>
                {LEVEL_LABEL[s.level]} {formatTimecode(s.start)}–{formatTimecode(s.end)}
              </span>
            ))}
          </div>
          {!analysis.beatsReliable ? (
            <div className="notice notice--warn">
              <Icon name="alert" size={16} />
              <div className="notice__body">
                The beat could not be detected with confidence (common with ambient music or tracks without drums). Plans will pace cuts
                by time; the Cinematic timing sync mode suits this track best.
              </div>
            </div>
          ) : null}
          {analysis.truncated ? <p className="muted small">Only the first 15 minutes of the track were analysed.</p> : null}
          <div className="analysis-card__footer">
            <span className="muted small">
              All values are estimates from the audio signal ({analysis.method.toLowerCase()}).
            </span>
            <button type="button" className="btn btn--sm btn--ghost" disabled={running} onClick={() => runAnalysis(project.id, musicId, { force: true })}>
              <Icon name="refresh" size={14} />
              Analyse again
            </button>
          </div>
        </>
      )}
    </section>
  )
}
