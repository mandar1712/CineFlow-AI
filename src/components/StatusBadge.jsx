import { PROJECT_STATUS, deriveProjectStatus } from '../../shared/project.js'

export default function StatusBadge({ project }) {
  const status = PROJECT_STATUS[deriveProjectStatus(project)]
  return (
    <span className={`badge badge--${status.tone === 'neutral' ? 'plain' : status.tone}`}>
      <span className="badge__dot" />
      {status.label}
    </span>
  )
}
