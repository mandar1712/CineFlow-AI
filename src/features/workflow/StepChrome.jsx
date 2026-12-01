import Icon from '../../components/Icon.jsx'
import { WORKFLOW_STEPS, getStep } from './steps.js'

export function StepHeader({ stepNumber, badge }) {
  const step = getStep(stepNumber)
  return (
    <header className="step-header">
      <div className="step-header__kicker">
        <span className="eyebrow">
          Step {step.n} of {WORKFLOW_STEPS.length}
        </span>
        {badge}
      </div>
      <h2>{step.title}</h2>
      <p>{step.description}</p>
    </header>
  )
}

export function StepFooter({ stepNumber, onNavigate, hint, nextDisabled = false }) {
  const prev = stepNumber > 1 ? getStep(stepNumber - 1) : null
  const next = stepNumber < WORKFLOW_STEPS.length ? getStep(stepNumber + 1) : null
  return (
    <footer className="step-footer">
      {hint ? <span className="step-footer__hint">{hint}</span> : null}
      <div className="step-footer__actions">
        {prev ? (
          <button type="button" className="btn btn--ghost" onClick={() => onNavigate(prev.n)}>
            <Icon name="arrowLeft" size={16} />
            {prev.short}
          </button>
        ) : null}
        {next ? (
          <button
            type="button"
            className={`btn ${next.available ? 'btn--primary' : ''}`}
            disabled={nextDisabled}
            onClick={() => onNavigate(next.n)}
          >
            {next.available ? `Continue to ${next.short}` : `See ${next.short} (coming later)`}
            <Icon name="arrowRight" size={16} />
          </button>
        ) : null}
      </div>
    </footer>
  )
}

export function ReadinessChecklist({ items }) {
  return (
    <ul className="checklist">
      {items.map((item) => (
        <li key={item.id}>
          <span className={`checklist__mark ${item.ok ? 'checklist__mark--ok' : ''}`}>
            <Icon name={item.ok ? 'check' : 'x'} size={12} strokeWidth={2.4} />
          </span>
          <span>
            <span className="checklist__label">{item.label}</span>
            <br />
            <span className="checklist__detail">{item.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}
