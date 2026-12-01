import { useEffect, useMemo, useState } from 'react'
import { alignCutsToBeats, formatTimecode, parseInstructions, planStatus, regenerateSection } from '../../../shared/director/index.js'
import { resolveDuration } from '../../../shared/output.js'
import { getReadiness } from '../../../shared/project.js'
import { useDialogs, useToast } from '../../components/feedbackContext.js'
import Icon from '../../components/Icon.jsx'
import SegmentedControl from '../../components/SegmentedControl.jsx'
import { useClock } from '../../hooks/useClock.js'
import { useStore } from '../../hooks/useStore.js'
import { analysisStore, getAnalysisEntry, loadAnalysis } from '../../services/analysisStore.js'
import { applyEdit, generate, getPlanEntry, loadPlan, planStore } from '../../services/planStore.js'
import { flushAll } from '../../services/projectsStore.js'
import { formatRelativeTime } from '../../utils/format.js'
import InterpretationPanel, { InterpretationList } from '../director/InterpretationPanel.jsx'
import { ReadinessChecklist } from '../workflow/StepChrome.jsx'
import ClipInspector from './ClipInspector.jsx'
import DirectorChooser from './DirectorChooser.jsx'
import { useAiDirector } from './useAiDirector.js'
import Timeline from './Timeline.jsx'
import VideoSettings from './VideoSettings.jsx'

const PACE_TEXT = { slow: 'Slow', medium: 'Medium', fast: 'Fast', faster: 'Very fast', accelerating: 'Speeding up' }

function SaveBadge({ entry }) {
  if (entry.saveError) return <span className="badge badge--danger">Not saved: {entry.saveError}</span>
  if (entry.saving || entry.dirty) return <span className="badge">Saving…</span>
  return (
    <span className="badge badge--ok">
      <Icon name="check" size={12} strokeWidth={2.4} /> Saved
    </span>
  )
}

export default function PlanStep({ project, onNavigate }) {
  const snapshot = useStore(planStore)
  const entry = getPlanEntry(snapshot, project.id)
  const { confirm } = useDialogs()
  const toast = useToast()
  const now = useClock()
  const [selected, setSelected] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [sectionError, setSectionError] = useState(null)
  const director = useAiDirector()

  const analysisSnapshot = useStore(analysisStore)
  const analysisEntry = getAnalysisEntry(analysisSnapshot, project.id)
  const musicId = project.music && !project.music.missing ? project.music.id : null
  useEffect(() => {
    if (musicId) loadAnalysis(project.id, musicId)
  }, [project.id, musicId])

  useEffect(() => {
    loadPlan(project.id)
  }, [project.id])

  const readiness = getReadiness(project)
  const ready = readiness.every((item) => item.ok)
  const plan = entry.plan
  const status = useMemo(() => (plan ? planStatus(plan, project) : null), [plan, project])
  const selectedIndex = plan ? Math.min(selected, plan.clips.length - 1) : 0

  async function runGenerate() {
    if (plan?.generator?.edited) {
      const ok = await confirm({
        title: 'Regenerate the whole plan?',
        message: 'Your manual changes to durations, transitions, motion and order will be replaced by a new plan.',
        confirmLabel: 'Regenerate',
        tone: 'danger',
      })
      if (!ok) return
    }
    await flushAll() // the server plans from the saved project, so save pending edits first
    const result = await generate(project.id, { provider: director.provider, consent: director.provider === 'ai' && director.consent })
    if (result.ok) {
      setSelected(0)
      if (result.director?.fallback) toast(`AI director not used: ${result.director.fallback.message} The rule-based director made the plan.`, { tone: 'error', duration: 9000 })
      else toast(`${plan ? 'Plan regenerated' : 'Editing plan generated'}${result.director?.provider === 'ai' ? ' by the AI director' : ''}`)
    } else {
      toast(result.error.message, { tone: 'error' })
    }
  }

  function regenerate(sectionId) {
    const result = applyEdit(project.id, (p) => regenerateSection(p, project, sectionId))
    setSectionError(result.ok ? null : result.message)
  }

  if (entry.status === 'idle' || entry.status === 'loading') {
    return (
      <div className="plan-loading" role="status">
        <span className="spinner" /> Loading the editing plan…
      </div>
    )
  }

  if (entry.status === 'error') {
    return (
      <div className="notice notice--danger" role="alert">
        <Icon name="alert" size={16} />
        <div className="notice__body">
          <strong>The plan could not be loaded.</strong>
          {entry.error}
        </div>
        <button type="button" className="btn btn--sm" onClick={() => loadPlan(project.id, { force: true })}>
          Retry
        </button>
      </div>
    )
  }

  if (!plan) {
    return (
      <div className="plan-empty">
        <section className="card card--pad plan-generate">
          <div className="panel-title">
            <h3>Generate the editing plan</h3>
            <span className={`badge ${ready ? 'badge--ok' : 'badge--warn'}`}>{ready ? 'Ready' : 'Not ready yet'}</span>
          </div>
          <p className="small">
            The Director reads your instructions and settings, spreads your photos over the{' '}
            {formatTimecode(resolveDuration(project.output))} video in story order, and picks timing, transitions and motion for each
            section. You can edit everything afterwards.
          </p>
          <ReadinessChecklist items={readiness} />
          <DirectorChooser projectId={project.id} />
          {entry.error ? (
            <div className="notice notice--danger" role="alert">
              <Icon name="alert" size={16} />
              <div className="notice__body">{entry.error}</div>
            </div>
          ) : null}
          <div className="plan-generate__actions">
            <button type="button" className="btn btn--primary btn--lg" disabled={!ready || entry.generating || !director.canGenerate} onClick={runGenerate}>
              {entry.generating ? <span className="spinner spinner--sm" /> : <Icon name="wand" size={17} />}
              {entry.generating ? (director.provider === 'ai' ? 'Asking the AI director…' : 'Generating…') : 'Generate editing plan'}
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => onNavigate(6)}>
              Edit instructions
            </button>
          </div>
        </section>
        <InterpretationPanel project={project} />
      </div>
    )
  }

  const D = plan.output.duration
  const syncMode = parseInstructions(project.director.instructions, { duration: D }).directives.sync ?? project.director.syncMode
  const wantsBeats = syncMode !== 'cinematic'
  const analysis = analysisEntry.analysis && analysisEntry.analysis.musicId === musicId ? analysisEntry.analysis : null
  const energy = analysis && plan.audio.musicId === musicId ? { values: analysis.energy.values, step: analysis.energy.step, offset: plan.audio.startOffset } : null
  const hasBeats = Boolean(plan.beats?.positions?.length)

  function alignToBeats() {
    const result = applyEdit(project.id, (p) => alignCutsToBeats(p, project))
    if (result.ok) toast('Cuts aligned to the nearest beats')
    else toast(result.message, { tone: 'error' })
  }

  const sectionsWithCounts = plan.sections.map((s) => ({ ...s, count: plan.clips.filter((c) => c.section === s.id).length }))

  return (
    <div className="plan">
      <div className="plan__bar">
        <div className="plan__meta">
          <span>
            <strong>{plan.clips.length}</strong> clips · <strong>{formatTimecode(D)}</strong> · {plan.output.width}×{plan.output.height}
          </span>
          <span className="muted small">
            {plan.generator.type === 'ai' ? `AI director (${plan.generator.model ?? 'Claude'})` : 'Rule-based director'}{hasBeats ? ` · ≈ ${Math.round(plan.beats.bpm ?? 0)} BPM beat grid (estimate)` : ''} · generated {formatRelativeTime(plan.createdAt, now).toLowerCase()}
            {plan.generator.edited ? ' · edited by you' : ''}
          </span>
        </div>
        <div className="plan__actions">
          <SaveBadge entry={entry} />
          <SegmentedControl
            label="Timeline zoom"
            value={zoom}
            onChange={setZoom}
            options={[
              { value: 1, label: 'Fit' },
              { value: 2, label: '2×' },
              { value: 4, label: '4×' },
            ]}
          />
          {hasBeats ? (
            <button type="button" className="btn btn--sm btn--ghost" onClick={alignToBeats} title="Move every cut (except next to locked clips) onto the nearest beat">
              <Icon name="pulse" size={14} />
              Align cuts to beats
            </button>
          ) : null}
          <button type="button" className="btn btn--sm" onClick={runGenerate} disabled={entry.generating || !ready || !director.canGenerate} title={director.canGenerate ? undefined : 'Allow sending your instructions to Anthropic (in the Director panel), or choose the rule-based director.'}>
            {entry.generating ? <span className="spinner spinner--sm" /> : <Icon name="refresh" size={14} />}
            {entry.generating && director.provider === 'ai' ? 'Asking the AI…' : 'Regenerate plan'}
          </button>
        </div>
      </div>

      {status && !status.validation.valid ? (
        <div className="notice notice--danger" role="alert">
          <Icon name="alert" size={16} />
          <div className="notice__body">
            <strong>This plan no longer matches the project.</strong>
            {status.validation.errors[0]?.message} Regenerate the plan to fix it.
          </div>
        </div>
      ) : status?.stale ? (
        <div className="notice notice--warn">
          <Icon name="alert" size={16} />
          <div className="notice__body">
            <strong>Out of date.</strong> Your photos, music, output or Director settings changed since this plan was generated.
          </div>
        </div>
      ) : null}
      {!ready ? (
        <div className="notice notice--warn">
          <Icon name="alert" size={16} />
          <div className="notice__body">
            <strong>The project is not ready to regenerate:</strong> {readiness.filter((r) => !r.ok).map((r) => r.detail).join('; ')}.
          </div>
        </div>
      ) : null}

      {wantsBeats && !project.analysisInfo ? (
        <div className="notice notice--info">
          <Icon name="pulse" size={16} />
          <div className="notice__body">
            <strong>Cuts are paced by time.</strong> Analyse the music so the Director can place cuts on the beat ({syncMode} sync), then
            regenerate the plan.
          </div>
          <button type="button" className="btn btn--sm" onClick={() => onNavigate(7)}>
            Analyse music
          </button>
        </div>
      ) : null}

      <Timeline project={project} plan={plan} selectedIndex={selectedIndex} onSelect={setSelected} zoom={zoom} energy={energy} />

      <div className="plan__columns">
        <div className="plan__main">
          <ClipInspector
            key={`${plan.clips[selectedIndex].id}:${selectedIndex}:${plan.editedAt ?? plan.createdAt}`}
            project={project}
            plan={plan}
            index={selectedIndex}
            onSelect={setSelected}
          />
          <section className="card card--pad">
            <div className="panel-title">
              <h3>Sections</h3>
              <span className="muted small">Regenerate tries a different rhythm, transitions and motion. Locked durations are kept.</span>
            </div>
            {sectionError ? <p className="field__error">{sectionError}</p> : null}
            <ul className="sections-list">
              {sectionsWithCounts.map((section) => (
                <li key={section.id} className={`sections-list__item sections-list__item--${section.type}`}>
                  <span className="sections-list__swatch" />
                  <span className="sections-list__text">
                    <strong>{section.label}</strong>
                    <span className="muted small">
                      {formatTimecode(section.start)}–{formatTimecode(section.end)} · {section.count} clips · {PACE_TEXT[section.pace] ?? section.pace}
                      {section.variant ? ` · variation ${section.variant}` : ''}
                    </span>
                  </span>
                  <button type="button" className="btn btn--sm" onClick={() => regenerate(section.id)}>
                    <Icon name="refresh" size={14} />
                    Regenerate
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <aside className="plan__aside">
          <section className="card card--pad">
            <div className="panel-title">
              <h3>How the Director read your instructions</h3>
            </div>
            <InterpretationList
              understood={plan.interpretation?.understood ?? []}
              decisions={plan.interpretation?.decisions ?? []}
              notes={plan.notes ?? []}
              emptyText="No instructions were given; the plan follows your style settings."
            />
            <button type="button" className="btn btn--ghost btn--sm" style={{ marginTop: 12 }} onClick={() => onNavigate(6)}>
              <Icon name="edit" size={14} />
              Edit instructions
            </button>
            <div className="plan__director">
              <DirectorChooser projectId={project.id} compact />
            </div>
          </section>
          <VideoSettings plan={plan} project={project} />
        </aside>
      </div>
    </div>
  )
}
