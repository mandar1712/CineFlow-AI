import { useState } from 'react'
import Icon from '../../components/Icon.jsx'
import SegmentedControl from '../../components/SegmentedControl.jsx'
import { api } from '../../services/api.js'
import { setAiConsent, setDirectorProvider } from '../../services/settingsStore.js'
import { useAiDirector } from './useAiDirector.js'

/** Shows exactly what the AI director would send for this project. */
function WhatIsSent({ projectId }) {
  const [state, setState] = useState({ status: 'idle', data: null, error: null })

  async function load(event) {
    if (!event.currentTarget.open || state.status !== 'idle') return
    setState({ status: 'loading', data: null, error: null })
    try {
      setState({ status: 'ready', data: await api.aiPreview(projectId), error: null })
    } catch (error) {
      setState({ status: 'error', data: null, error: error.message })
    }
  }

  return (
    <details className="ai-sent" onToggle={load}>
      <summary>See exactly what is sent</summary>
      {state.status === 'loading' ? <p className="muted small">Loading…</p> : null}
      {state.error ? <p className="field__error">{state.error}</p> : null}
      {state.data ? (
        <>
          <p className="small">Your instructions:</p>
          <pre className="ai-sent__block">{state.data.instructions || '(none — nothing would be sent)'}</pre>
          <p className="small">Project facts:</p>
          <pre className="ai-sent__block">{JSON.stringify(state.data.context, null, 2)}</pre>
          <p className="muted small">Plus CineFlow’s fixed description of the settings it understands. No photos, music, file names or project names.</p>
        </>
      ) : null}
    </details>
  )
}

/**
 * Picks the director used by Generate: the local rule-based director (default) or the
 * optional AI director, which needs to be set up on the server and allowed by the user.
 */
export default function DirectorChooser({ projectId, compact = false }) {
  const { ai, available, provider, consent } = useAiDirector()

  return (
    <div className={`director-chooser${compact ? ' director-chooser--compact' : ''}`}>
      <div className="director-chooser__row">
        <span className="field__label">Director</span>
        <SegmentedControl
          label="Director"
          value={provider}
          onChange={setDirectorProvider}
          options={[
            { value: 'rule-based', label: 'Rule-based', title: 'Runs on this computer. No account or internet needed.' },
            { value: 'ai', label: 'AI (Claude)', disabled: !available, title: available ? `Anthropic ${ai.model}` : ai?.reason ?? 'Not set up' },
          ]}
        />
      </div>
      {provider === 'rule-based' ? (
        <p className="muted small">
          Runs on this computer; nothing is sent anywhere.
          {available ? '' : ' An optional AI director can be set up with an Anthropic API key (see Settings).'}
        </p>
      ) : (
        <div className={`notice ${consent ? 'notice--info' : 'notice--warn'} ai-consent`}>
          <Icon name={consent ? 'info' : 'alert'} size={16} />
          <div className="notice__body">
            <strong>The AI director sends your instructions to Anthropic ({ai.model}).</strong>
            It sends the text of your Director instructions and a few facts (video length, number of photos, style settings, music tempo) —
            never your photos, music, file names or project name. Its answer is checked by CineFlow before it is used, and if it cannot be
            used, the rule-based director makes the plan instead.
            <label className="ai-consent__check">
              <input type="checkbox" checked={consent} onChange={(event) => setAiConsent(event.target.checked)} />
              <span>Allow sending my instructions to Anthropic</span>
            </label>
            <WhatIsSent projectId={projectId} />
          </div>
        </div>
      )}
    </div>
  )
}
