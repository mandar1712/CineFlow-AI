import { deriveProjectStatus } from '../../shared/project.js'
import { BUILT_IN_TEMPLATES } from '../../shared/templates.js'
import EmptyState from '../components/EmptyState.jsx'
import Icon from '../components/Icon.jsx'
import ProjectCard from '../features/projects/ProjectCard.jsx'
import { useProjectActions } from '../features/projects/useProjectActions.js'
import TemplateCard from '../features/templates/TemplateCard.jsx'
import { useClock } from '../hooks/useClock.js'
import { navigate } from '../hooks/useHashRoute.js'
import { useStore } from '../hooks/useStore.js'
import { projectsStore, sortByRecent } from '../services/projectsStore.js'
import { ROUTES } from '../utils/routes.js'

const FLOW = [
  { icon: 'image', title: 'Upload your photos', detail: 'Thumbnails, ordering and validation' },
  { icon: 'music', title: 'Add your music', detail: 'Preview and length check' },
  { icon: 'wand', title: 'Describe your vision', detail: 'Style settings and director notes' },
  { icon: 'film', title: 'CineFlow creates your video', detail: 'Plan, preview and render an MP4' },
]

const BUILD_STATUS = [
  { done: true, title: 'Projects, uploads & settings', detail: 'Phase 1 · available now' },
  { done: true, title: 'Local backend & media storage', detail: 'Phase 2 · projects and media saved on disk' },
  { done: true, title: 'Rule-based AI Director', detail: 'Phase 3 · instructions to an editable timeline' },
  { done: true, title: 'Beat & energy analysis', detail: 'Phase 4 · tempo estimate, beats and energy' },
  { done: true, title: 'FFmpeg MP4 rendering', detail: 'Phase 5 · real transitions, motion, titles and music' },
  { done: true, title: 'Preview & export workflow', detail: 'Phase 6 · draft preview, progress, cancel and history' },
  { done: true, title: 'Looks, effects & optional AI director', detail: 'Phase 7 · colour looks, vignette, grain, new transitions, Claude (opt-in)' },
]

export default function DashboardPage() {
  const projects = useStore(projectsStore)
  const now = useClock()
  const actions = useProjectActions()

  const recent = sortByRecent(projects).slice(0, 4)
  const statuses = projects.map(deriveProjectStatus)
  const stats = [
    { label: 'Projects', value: projects.length },
    { label: 'Ready for planning', value: statuses.filter((s) => s === 'ready').length },
    { label: 'Plans ready', value: statuses.filter((s) => s === 'planned').length },
    { label: 'Videos rendered', value: projects.reduce((sum, p) => sum + p.exports.length, 0) },
  ]

  return (
    <div className="page">
      <section className="hero">
        <div className="hero__text">
          <span className="eyebrow">Welcome to CineFlow AI</span>
          <h1 className="hero__title">
            Upload your photos. Add your music. <em>Describe your vision.</em>
          </h1>
          <p className="hero__lead">
            Set up a cinematic photo montage in a few guided steps. Tell the AI Director how the edit should feel, from a slow
            opening to a powerful beat drop.
          </p>
          <div className="hero__actions">
            <a className="btn btn--primary btn--lg" href={`#${ROUTES.newProject}`}>
              <Icon name="plus" size={17} />
              Create new video
            </a>
            <a className="btn btn--lg" href={`#${ROUTES.templates}`}>
              Browse templates
            </a>
          </div>
        </div>
        <div className="hero__flow" aria-hidden="true">
          {FLOW.map((step) => (
            <div key={step.title} className="flow-step">
              <span className="flow-step__icon">
                <Icon name={step.icon} size={17} />
              </span>
              <span className="flow-step__text">
                <span className="flow-step__title">{step.title}</span>
                <span className="flow-step__detail">{step.detail}</span>
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="stats">
          {stats.map((stat) => (
            <div key={stat.label} className="stat">
              <span className="stat__value">{stat.value}</span>
              <span className="stat__label">{stat.label}</span>
              {stat.hint ? <span className="muted small">{stat.hint}</span> : null}
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section__head">
          <div>
            <h2>Recent projects</h2>
          </div>
          {projects.length > 0 ? (
            <a className="btn btn--ghost btn--sm" href={`#${ROUTES.projects}`}>
              View all
              <Icon name="arrowRight" size={14} />
            </a>
          ) : null}
        </div>
        {recent.length === 0 ? (
          <EmptyState
            icon="film"
            title="No projects yet"
            actions={
              <a className="btn btn--primary" href={`#${ROUTES.newProject}`}>
                <Icon name="plus" size={16} />
                Create your first video
              </a>
            }
          >
            Start a project from scratch or from a template. Your projects appear here.
          </EmptyState>
        ) : (
          <div className="project-grid">
            {recent.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                now={now}
                actions={actions}
              />
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <div className="section__head">
          <div>
            <h2>Editing templates</h2>
            <p>Start with a proven style and director brief, then make it yours.</p>
          </div>
          <a className="btn btn--ghost btn--sm" href={`#${ROUTES.templates}`}>
            All templates
            <Icon name="arrowRight" size={14} />
          </a>
        </div>
        <div className="template-grid">
          {BUILT_IN_TEMPLATES.slice(0, 3).map((template) => (
            <TemplateCard
              key={template.id}
              compact
              {...template}
              onUse={() => navigate(`${ROUTES.newProject}?template=${template.id}`)}
            />
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section__head">
          <div>
            <h2>Build status</h2>
            <p>What works today and what is coming next.</p>
          </div>
        </div>
        <div className="roadmap">
          {BUILD_STATUS.map((item) => (
            <div key={item.title} className={`roadmap__item ${item.done ? 'roadmap__item--done' : ''}`}>
              <Icon name={item.done ? 'check' : 'clock'} size={16} />
              <span className="roadmap__text">
                <span className="roadmap__title">{item.title}</span>
                <span className="roadmap__detail">{item.detail}</span>
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
