import { useEffect } from 'react'
import AppShell from './components/AppShell.jsx'
import DialogProvider from './components/DialogProvider.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import { useToast } from './components/feedbackContext.js'
import Icon from './components/Icon.jsx'
import ToastProvider from './components/ToastProvider.jsx'
import { useHashRoute } from './hooks/useHashRoute.js'
import { useStore } from './hooks/useStore.js'
import DashboardPage from './pages/DashboardPage.jsx'
import NewProjectPage from './pages/NewProjectPage.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'
import ProjectEditorPage from './pages/ProjectEditorPage.jsx'
import ProjectsPage from './pages/ProjectsPage.jsx'
import SettingsPage from './pages/SettingsPage.jsx'
import TemplatesPage from './pages/TemplatesPage.jsx'
import { connectToServer } from './services/projectsStore.js'
import { clearMigrationNotice, serverStore } from './services/serverStore.js'
import { settingsStore } from './services/settingsStore.js'

import './App.css'
import './features/workflow/workflow.css'
import './features/media/media.css'
import './features/export/output.css'
import './features/director/director.css'
import './features/timeline/timeline.css'
import './features/preview/preview.css'
import './pages/pages.css'

const TITLES = {
  dashboard: 'Dashboard',
  newProject: 'New Project',
  projects: 'My Projects',
  project: 'Project',
  templates: 'Templates',
  settings: 'Settings',
  notFound: 'Not found',
}

function Page({ route }) {
  switch (route.name) {
    case 'dashboard':
      return <DashboardPage />
    case 'newProject':
      return <NewProjectPage key={JSON.stringify(route.query)} query={route.query} />
    case 'projects':
      return <ProjectsPage />
    case 'project':
      return <ProjectEditorPage key={route.params.projectId} projectId={route.params.projectId} step={route.params.step} />
    case 'templates':
      return <TemplatesPage />
    case 'settings':
      return <SettingsPage />
    default:
      return <NotFoundPage />
  }
}

function BootScreen({ server }) {
  if (server.status === 'connecting') {
    return (
      <div className="boot" role="status">
        <div className="boot__card">
          <span className="spinner" />
          <h2>Connecting to the local server…</h2>
          <p className="muted">Loading your projects from the project folder.</p>
        </div>
      </div>
    )
  }
  return (
    <div className="boot" role="alert">
      <div className="boot__card">
        <Icon name="server" size={26} />
        <h2>The CineFlow local server is not running</h2>
        <p>
          Projects and media are stored by a small server on this computer. Start the app with <code>npm run dev</code> (or{' '}
          <code>npm start</code> after <code>npm run build</code>), then retry.
        </p>
        {server.error ? <p className="muted small">{server.error}</p> : null}
        <div className="boot__actions">
          <button type="button" className="btn btn--primary" onClick={() => connectToServer()}>
            <Icon name="refresh" size={16} />
            Retry
          </button>
        </div>
      </div>
    </div>
  )
}

/** Shows a one-time notice after Phase 1 projects were moved out of browser storage. */
function MigrationNotice() {
  const { migrated } = useStore(serverStore)
  const toast = useToast()
  useEffect(() => {
    if (!migrated) return
    toast(`Moved ${migrated} project${migrated === 1 ? '' : 's'} from browser storage to the project folder. Re-add their media files.`, {
      tone: 'info',
      duration: 8000,
    })
    clearMigrationNotice()
  }, [migrated, toast])
  return null
}

export default function App() {
  const route = useHashRoute()
  const { reduceMotion } = useStore(settingsStore)
  const server = useStore(serverStore)

  useEffect(() => {
    connectToServer()
  }, [])

  useEffect(() => {
    document.title = `${TITLES[route.name] ?? 'CineFlow'} · CineFlow AI`
  }, [route.name])

  useEffect(() => {
    if (reduceMotion) document.documentElement.dataset.motion = 'reduced'
    else delete document.documentElement.dataset.motion
  }, [reduceMotion])

  return (
    <ToastProvider>
      <DialogProvider>
        <MigrationNotice />
        <AppShell routeName={route.name}>
          {server.status === 'ready' ? (
            <ErrorBoundary key={route.path}>
              <Page route={route} />
            </ErrorBoundary>
          ) : (
            <BootScreen server={server} />
          )}
        </AppShell>
      </DialogProvider>
    </ToastProvider>
  )
}
