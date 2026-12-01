import { useState } from 'react'
import { PROJECT_STATUS, deriveProjectStatus } from '../../shared/project.js'
import EmptyState from '../components/EmptyState.jsx'
import Icon from '../components/Icon.jsx'
import ProjectCard from '../features/projects/ProjectCard.jsx'
import { useProjectActions } from '../features/projects/useProjectActions.js'
import { useClock } from '../hooks/useClock.js'
import { useStore } from '../hooks/useStore.js'
import { projectsStore } from '../services/projectsStore.js'
import { formatBytes, formatRelativeTime } from '../utils/format.js'
import { ROUTES, projectPath } from '../utils/routes.js'
import { formatTimecode } from '../../shared/director/index.js'

const SORTS = {
  recent: { label: 'Recently edited', compare: (a, b) => b.updatedAt - a.updatedAt },
  created: { label: 'Newest first', compare: (a, b) => b.createdAt - a.createdAt },
  name: { label: 'Name (A–Z)', compare: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) },
}

export default function ProjectsPage() {
  const projects = useStore(projectsStore)
  const now = useClock()
  const actions = useProjectActions()
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('recent')
  const [status, setStatus] = useState('all')

  const needle = query.trim().toLowerCase()
  const visible = projects
    .filter((p) => !needle || p.name.toLowerCase().includes(needle) || p.description.toLowerCase().includes(needle))
    .filter((p) => status === 'all' || deriveProjectStatus(p) === status)
    .sort(SORTS[sort].compare)

  const exports = projects
    .flatMap((p) => p.exports.map((e) => ({ ...e, projectId: p.id, projectName: p.name })))
    .sort((a, b) => b.createdAt - a.createdAt)

  return (
    <div className="page">
      <header className="page-header">
        <div className="page-header__text">
          <span className="eyebrow">Library</span>
          <h1>My Projects</h1>
          <p>Open, rename, duplicate or delete your projects. Projects and media are saved in the local project folder.</p>
        </div>
        <div className="page-header__actions">
          <a className="btn btn--primary" href={`#${ROUTES.newProject}`}>
            <Icon name="plus" size={16} />
            New project
          </a>
        </div>
      </header>

      {projects.length === 0 ? (
        <EmptyState
          icon="folder"
          title="No projects yet"
          actions={
            <>
              <a className="btn btn--primary" href={`#${ROUTES.newProject}`}>
                Create a project
              </a>
              <a className="btn" href={`#${ROUTES.templates}`}>
                Browse templates
              </a>
            </>
          }
        >
          Projects keep your photo order, music choice, output settings and director instructions together.
        </EmptyState>
      ) : (
        <>
          <div className="list-toolbar">
            <label className="search">
              <Icon name="search" size={16} />
              <span className="visually-hidden">Search projects</span>
              <input
                className="input"
                type="search"
                placeholder="Search projects"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <select className="select" value={status} aria-label="Filter by status" onChange={(event) => setStatus(event.target.value)}>
              <option value="all">All statuses</option>
              {Object.entries(PROJECT_STATUS).map(([id, info]) => (
                <option key={id} value={id}>
                  {info.label}
                </option>
              ))}
            </select>
            <select className="select" value={sort} aria-label="Sort projects" onChange={(event) => setSort(event.target.value)}>
              {Object.entries(SORTS).map(([id, info]) => (
                <option key={id} value={id}>
                  {info.label}
                </option>
              ))}
            </select>
            <span className="muted small" style={{ marginLeft: 'auto' }}>
              {visible.length} of {projects.length}
            </span>
          </div>

          {visible.length === 0 ? (
            <EmptyState icon="search" title="No matching projects">
              Try a different search or status filter.
            </EmptyState>
          ) : (
            <div className="project-grid">
              {visible.map((project) => (
                <ProjectCard
                  key={project.id}
                  project={project}
                    now={now}
                  actions={actions}
                />
              ))}
            </div>
          )}
        </>
      )}

      <section className="section">
        <div className="section__head">
          <div>
            <h2>Export history</h2>
            <p>Rendered videos and where they were saved.</p>
          </div>
        </div>
        {exports.length === 0 ? (
          <EmptyState icon="export" title="No videos rendered yet">
            Render a project in Step 10 (Render &amp; export). Finished videos are listed here, newest first.
          </EmptyState>
        ) : (
          <ul className="export-list">
            {exports.map((item) => (
              <li key={item.id} className="export-list__item">
                <a className="export-list__main" href={`#${projectPath(item.projectId, 10)}`}>
                  <Icon name={item.missing ? 'alert' : 'film'} size={14} />
                  <span className="export-list__name">{item.name}</span>
                  <span className="muted small">
                    {item.projectName} ·{' '}
                    {item.missing ? 'file missing' : `${formatTimecode(item.duration)} · ${item.width}×${item.height} · ${formatBytes(item.size)}`} ·{' '}
                    {formatRelativeTime(item.createdAt, now)}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
