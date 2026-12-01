import { useMemo } from 'react'
import { parseInstructions } from '../../../shared/director/index.js'
import { resolveDuration } from '../../../shared/output.js'
import Icon from '../../components/Icon.jsx'
import { useAiDirector } from '../timeline/useAiDirector.js'

const NOTE_STYLE = {
  unsupported: { icon: 'x', tone: 'danger', label: 'Not supported' },
  ambiguous: { icon: 'alert', tone: 'warn', label: 'Needs attention' },
  info: { icon: 'info', tone: 'info', label: 'Note' },
}

/** Lists what the director understood, the planner's own decisions and every note. */
export function InterpretationList({ understood = [], decisions = [], notes = [], emptyText }) {
  if (!understood.length && !decisions.length && !notes.length) {
    return <p className="muted small">{emptyText}</p>
  }
  const order = ['unsupported', 'ambiguous', 'info']
  const sortedNotes = [...notes].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))
  return (
    <div className="interpretation">
      {understood.length ? (
        <ul className="interpretation__list">
          {understood.map((item, i) => (
            <li key={`${item.text}-${i}`} className="interpretation__item" title={item.source ? `From: “${item.source}”` : undefined}>
              <Icon name="check" size={13} strokeWidth={2.4} />
              <span className="interpretation__scope">{item.scopeLabel}</span>
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {decisions.length ? (
        <ul className="interpretation__list">
          {decisions.map((text) => (
            <li key={text} className="interpretation__item interpretation__item--decision">
              <Icon name="wand" size={13} />
              <span className="interpretation__scope">Director</span>
              <span>{text}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {sortedNotes.length ? (
        <ul className="interpretation__notes">
          {sortedNotes.map((note, i) => {
            const style = NOTE_STYLE[note.type] ?? NOTE_STYLE.info
            return (
              <li key={`${note.message}-${i}`} className={`interpretation__note interpretation__note--${style.tone}`}>
                <Icon name={style.icon} size={14} strokeWidth={2.2} />
                <span>
                  <strong>{style.label}:</strong> {note.message}
                </span>
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}

/** Live reading of the current instructions, updated as the user types. */
export default function InterpretationPanel({ project }) {
  const duration = resolveDuration(project.output)
  const instructions = project.director.instructions
  const result = useMemo(() => parseInstructions(instructions, { duration }), [instructions, duration])
  const { provider } = useAiDirector()
  const counts = {
    understood: result.understood.length,
    issues: result.notes.filter((n) => n.type !== 'info').length,
  }
  return (
    <section className="card card--pad">
      <div className="panel-title">
        <h3>What the Director understood</h3>
        {instructions.trim() ? (
          <span className={`badge ${counts.issues ? 'badge--warn' : 'badge--ok'}`}>
            {counts.understood} understood{counts.issues ? ` · ${counts.issues} to review` : ''}
          </span>
        ) : null}
      </div>
      <InterpretationList
        understood={result.understood}
        notes={result.notes}
        emptyText="No instructions yet. The plan will follow your style settings. Type above to see how each sentence is read."
      />
      {provider === 'ai' ? (
        <p className="muted small" style={{ marginTop: 10 }}>
          This is the rule-based reading. You chose the AI director: Claude reads these instructions when you generate the plan in Step 8, and the
          plan shows how it read them.
        </p>
      ) : null}
    </section>
  )
}
