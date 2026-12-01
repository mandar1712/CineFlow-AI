import { MIN_PHOTOS_FOR_PLAN } from '../../shared/constants.js'
import EmptyState from '../components/EmptyState.jsx'
import Icon from '../components/Icon.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import StyleFields from '../features/director/StyleFields.jsx'
import DirectorStep from '../features/director/DirectorStep.jsx'
import OutputStep from '../features/export/OutputStep.jsx'
import RenderStep from '../features/export/RenderStep.jsx'
import MusicStep from '../features/media/MusicStep.jsx'
import AnalyzeStep from '../features/media/AnalyzeStep.jsx'
import PhotosStep from '../features/media/PhotosStep.jsx'
import PlanStep from '../features/timeline/PlanStep.jsx'
import PreviewStep from '../features/preview/PreviewStep.jsx'
import { useProjectActions } from '../features/projects/useProjectActions.js'
import DetailsStep from '../features/workflow/DetailsStep.jsx'
import { StepFooter, StepHeader } from '../features/workflow/StepChrome.jsx'
import StepRail from '../features/workflow/StepRail.jsx'
import UpcomingStep from '../features/workflow/UpcomingStep.jsx'
import { getMissingPhotoIds, getStep } from '../features/workflow/steps.js'
import { useClock } from '../hooks/useClock.js'
import { navigate } from '../hooks/useHashRoute.js'
import { useStore } from '../hooks/useStore.js'
import { findProject, projectsStore, updateProject } from '../services/projectsStore.js'
import { formatRelativeTime } from '../utils/format.js'
import { api } from '../services/api.js'
import { useToast } from '../components/feedbackContext.js'
import { ROUTES, projectPath } from '../utils/routes.js'

function footerHint(stepNumber, project, missingCount) {
  if (stepNumber === 2 && project.photos.length < MIN_PHOTOS_FOR_PLAN) {
    return `Add at least ${MIN_PHOTOS_FOR_PLAN} photos before an editing plan can be generated.`
  }
  if (stepNumber === 2 && missingCount) return 'Re-add or remove missing photos before generating a plan.'
  if (stepNumber === 3 && !project.music) return 'A music track is needed before an editing plan can be generated.'
  if (stepNumber === 6 && !project.director.instructions.trim()) return 'Instructions are optional. Style settings alone are enough.'
  if (stepNumber === 7) return 'Analysis is optional but lets cuts follow the beat. Results are estimates.'
  if (stepNumber === 8) return 'Edits save automatically. Render the video in Step 10.'
  if (stepNumber === 9) return 'The preview is a low-resolution draft; the final render is full quality.'
  if (stepNumber === 10) return 'Videos are saved in the project folder. You can leave this page while a render runs.'
  return null
}

export default function ProjectEditorPage({ projectId, step }) {
  const projects = useStore(projectsStore)
  const now = useClock()
  const actions = useProjectActions()
  const toast = useToast()
  const project = findProject(projects, projectId)

  if (!project) {
    return (
      <div className="page">
        <EmptyState
          icon="folder"
          title="Project not found"
          actions={
            <a className="btn btn--primary" href={`#${ROUTES.projects}`}>
              Go to My Projects
            </a>
          }
        >
          It may have been deleted, or the link is out of date.
        </EmptyState>
      </div>
    )
  }

  const current = step ?? project.currentStep
  const stepInfo = getStep(current)
  const missingCount = getMissingPhotoIds(project).length

  function goTo(n) {
    updateProject(project.id, { currentStep: n }, { touch: false })
    navigate(projectPath(project.id, n))
    document.getElementById('main')?.scrollTo({ top: 0 })
  }

  let content
  switch (current) {
    case 1:
      content = <DetailsStep key={project.id} project={project} />
      break
    case 2:
      content = <PhotosStep project={project} />
      break
    case 3:
      content = <MusicStep project={project} />
      break
    case 4:
      content = <OutputStep key={project.id} project={project} />
      break
    case 5:
      content = (
        <StyleFields
          director={project.director}
          onChange={(patch) => updateProject(project.id, (p) => ({ director: { ...p.director, ...patch } }))}
        />
      )
      break
    case 6:
      content = <DirectorStep project={project} onNavigate={goTo} />
      break
    case 7:
      content = <AnalyzeStep project={project} onNavigate={goTo} />
      break
    case 8:
      content = <PlanStep project={project} onNavigate={goTo} />
      break
    case 9:
      content = <PreviewStep project={project} onNavigate={goTo} />
      break
    case 10:
      content = <RenderStep project={project} onNavigate={goTo} />
      break
    default:
      content = <UpcomingStep stepNumber={current} project={project} />
  }

  return (
    <div className="editor">
      <header className="editor__header">
        <a className="editor__crumb" href={`#${ROUTES.projects}`}>
          <Icon name="chevronLeft" size={15} />
          My Projects
        </a>
        <span className="muted">/</span>
        <div className="editor__title">
          <h1 title={project.name}>{project.name}</h1>
          <button type="button" className="icon-btn" aria-label="Rename project" onClick={() => actions.rename(project)}>
            <Icon name="edit" size={15} />
          </button>
          <StatusBadge project={project} />
        </div>
        <div className="editor__meta">
          <span>Saved · {formatRelativeTime(project.updatedAt, now)}</span>
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            title="Open this project's folder (media, plan and rendered videos) in Explorer"
            onClick={() => api.revealProject(project.id).catch((error) => toast(error.message, { tone: 'error' }))}
          >
            <Icon name="folder" size={15} />
            Open folder
          </button>
          <button type="button" className="btn btn--sm btn--ghost" onClick={() => actions.duplicate(project, { open: true })}>
            <Icon name="copy" size={15} />
            Duplicate
          </button>
          <button type="button" className="btn btn--sm btn--ghost" onClick={() => actions.remove(project, { leave: true })}>
            <Icon name="trash" size={15} />
            Delete
          </button>
        </div>
      </header>
      <div className="editor__body">
        <StepRail project={project} currentStep={current} onSelect={goTo} />
        <section className="editor__content">
          <div className="editor__inner" key={current}>
            <StepHeader
              stepNumber={current}
              badge={
                stepInfo.available ? null : <span className="badge badge--info">Coming in Phase {stepInfo.phase}</span>
              }
            />
            {content}
            <StepFooter stepNumber={current} onNavigate={goTo} hint={footerHint(current, project, missingCount)} />
          </div>
        </section>
      </div>
    </div>
  )
}
