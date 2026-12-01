import { useStore } from '../hooks/useStore.js'
import { flushAll, projectsStore, syncStore } from '../services/projectsStore.js'
import { serverStore } from '../services/serverStore.js'
import { ROUTES } from '../utils/routes.js'
import Brand from './Brand.jsx'
import Icon from './Icon.jsx'

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dashboard', href: ROUTES.dashboard, match: ['dashboard'] },
  { id: 'new', label: 'New Project', icon: 'plus', href: ROUTES.newProject, match: ['newProject'] },
  { id: 'projects', label: 'My Projects', icon: 'folder', href: ROUTES.projects, match: ['projects', 'project'] },
  { id: 'templates', label: 'Templates', icon: 'layers', href: ROUTES.templates, match: ['templates'] },
  { id: 'settings', label: 'Settings', icon: 'sliders', href: ROUTES.settings, match: ['settings'] },
]

function SaveState() {
  const sync = useStore(syncStore)
  const server = useStore(serverStore)
  if (server.status === 'offline') {
    return (
      <div className="save-state save-state--error" role="alert">
        <Icon name="alert" size={15} />
        Local server offline
      </div>
    )
  }
  if (sync.error && sync.pending > 0) {
    return (
      <div className="save-state save-state--error" role="alert">
        <Icon name="alert" size={15} />
        <span>
          Not saved: {sync.error}{' '}
          <button type="button" className="link-btn" onClick={() => flushAll()}>
            Retry
          </button>
        </span>
      </div>
    )
  }
  if (sync.pending > 0 || sync.saving) {
    return (
      <div className="save-state">
        <span className="spinner spinner--sm" />
        Saving…
      </div>
    )
  }
  return (
    <div className="save-state">
      <Icon name="check" size={15} />
      All changes saved
    </div>
  )
}

export default function AppShell({ routeName, children }) {
  const projects = useStore(projectsStore)

  return (
    <div className="app">
      <aside className="sidebar">
        <Brand />
        <nav className="nav" aria-label="Main">
          <span className="eyebrow nav__label">Studio</span>
          {NAV_ITEMS.map((item) => (
            <a
              key={item.id}
              className="nav__link"
              href={`#${item.href}`}
              aria-current={item.match.includes(routeName) ? 'page' : undefined}
            >
              <Icon name={item.icon} size={18} />
              {item.label}
              {item.id === 'projects' && projects.length > 0 ? (
                <span className="nav__count">{projects.length}</span>
              ) : null}
            </a>
          ))}
        </nav>
        <div className="sidebar__footer">
          <SaveState />
          <span className="muted small">
            Projects and media are stored in the local project folder on this computer.
          </span>
        </div>
      </aside>
      <main className="main" id="main">
        {children}
      </main>
    </div>
  )
}
