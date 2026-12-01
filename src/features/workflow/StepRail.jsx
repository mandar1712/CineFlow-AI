import Icon from '../../components/Icon.jsx'
import { WORKFLOW_STEPS, getStepStatus } from './steps.js'

const STATUS_TEXT = {
  complete: 'Complete',
  attention: 'Needs attention',
  incomplete: 'To do',
  optional: 'Optional',
  upcoming: 'Coming later',
}

/**
 * Vertical list of the ten workflow steps. When `project` is null (creating a new
 * project) only step 1 is active and the rest are shown as locked.
 */
export default function StepRail({ project, currentStep, onSelect }) {
  return (
    <nav className="step-rail" aria-label="Project steps">
      <ol>
        {WORKFLOW_STEPS.map((step) => {
          const status = project ? getStepStatus(step, project) : step.n === 1 ? 'incomplete' : 'locked'
          const active = step.n === currentStep
          const disabled = !project && step.n !== 1
          return (
            <li key={step.n}>
              <button
                type="button"
                className={`step-rail__item step-rail__item--${status}`}
                aria-current={active ? 'step' : undefined}
                disabled={disabled}
                onClick={() => onSelect?.(step.n)}
              >
                <span className="step-rail__marker">
                  {status === 'complete' ? (
                    <Icon name="check" size={13} strokeWidth={2.4} />
                  ) : status === 'attention' ? (
                    <Icon name="alert" size={12} strokeWidth={2.2} />
                  ) : status === 'upcoming' || status === 'locked' ? (
                    <Icon name="lock" size={11} strokeWidth={2.2} />
                  ) : (
                    step.n
                  )}
                </span>
                <span className="step-rail__text">
                  <span className="step-rail__title">{step.title}</span>
                  <span className="step-rail__status">
                    {status === 'upcoming' ? `Phase ${step.phase}` : status === 'locked' ? 'Create project first' : STATUS_TEXT[status]}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
