import Icon from '../../components/Icon.jsx'
import { getReadiness } from '../../../shared/project.js'
import { ReadinessChecklist } from './StepChrome.jsx'
import { getStep } from './steps.js'

/** Explains a workflow step that is planned for a later phase. No fake actions. */
export default function UpcomingStep({ stepNumber, project }) {
  const step = getStep(stepNumber)
  const readiness = getReadiness(project)
  const ready = readiness.every((item) => item.ok)

  return (
    <div className="upcoming">
      <section className="card card--pad">
        <div className="panel-title">
          <h3>What this step will do</h3>
          <span className="badge badge--info">Arrives in Phase {step.phase}</span>
        </div>
        <ul className="upcoming__list">
          {step.plans.map((plan) => (
            <li key={plan}>
              <Icon name="chevronRight" size={14} />
              {plan}
            </li>
          ))}
        </ul>
        <div className="notice notice--info" style={{ marginTop: 20 }}>
          <Icon name="info" size={16} />
          <div className="notice__body">
            This step is not built yet. Your settings and instructions are saved and will be used when it arrives.
          </div>
        </div>
      </section>
      <section className="card card--pad">
        <div className="panel-title">
          <h3>Project readiness</h3>
          <span className={`badge ${ready ? 'badge--ok' : 'badge--warn'}`}>{ready ? 'Ready' : 'Incomplete'}</span>
        </div>
        <ReadinessChecklist items={readiness} />
      </section>
    </div>
  )
}
