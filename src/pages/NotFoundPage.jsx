import EmptyState from '../components/EmptyState.jsx'
import { ROUTES } from '../utils/routes.js'

export default function NotFoundPage() {
  return (
    <div className="page">
      <EmptyState
        icon="search"
        title="Page not found"
        actions={
          <a className="btn btn--primary" href={`#${ROUTES.dashboard}`}>
            Back to Dashboard
          </a>
        }
      >
        This address doesn’t match any page in CineFlow AI.
      </EmptyState>
    </div>
  )
}
