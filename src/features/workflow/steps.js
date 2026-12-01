import { validateOutput } from '../../../shared/output.js'
import { MIN_PHOTOS_FOR_PLAN } from '../../../shared/constants.js'
import { planInputsKey, validateProjectName } from '../../../shared/project.js'

export const WORKFLOW_STEPS = [
  {
    n: 1,
    id: 'details',
    title: 'Project details',
    short: 'Details',
    icon: 'edit',
    available: true,
    description: 'Name your video and note what it is for.',
  },
  {
    n: 2,
    id: 'photos',
    title: 'Upload photos',
    short: 'Photos',
    icon: 'image',
    available: true,
    description: 'Add the photos for your montage and arrange them in story order.',
  },
  {
    n: 3,
    id: 'music',
    title: 'Upload music',
    short: 'Music',
    icon: 'music',
    available: true,
    description: 'Choose the soundtrack your edit will follow.',
  },
  {
    n: 4,
    id: 'output',
    title: 'Configure output',
    short: 'Output',
    icon: 'ratio',
    available: true,
    description: 'Set the length, shape and resolution of the final video.',
  },
  {
    n: 5,
    id: 'style',
    title: 'Editing style',
    short: 'Style',
    icon: 'sliders',
    available: true,
    description: 'Pick the overall look, pacing, transitions and how closely cuts follow the beat.',
  },
  {
    n: 6,
    id: 'director',
    title: 'Custom AI Director',
    short: 'Director',
    icon: 'wand',
    available: true,
    description: 'Describe the edit you want in your own words.',
  },
  {
    n: 7,
    id: 'analyze',
    title: 'Analyze media',
    short: 'Analyze',
    icon: 'pulse',
    available: true,
    description: 'Estimate the music’s tempo, beats and energy, and check your photos against the output format.',
  },
  {
    n: 8,
    id: 'plan',
    title: 'Editing plan',
    short: 'Plan',
    icon: 'timeline',
    available: true,
    description: 'Turn your settings and instructions into a timeline, then adjust order, durations, transitions and motion.',
  },
  {
    n: 9,
    id: 'preview',
    title: 'Preview',
    short: 'Preview',
    icon: 'monitor',
    available: true,
    description: 'Watch a quick draft render of the plan, made by the same renderer as the final video.',
  },
  {
    n: 10,
    id: 'export',
    title: 'Render & export',
    short: 'Export',
    icon: 'export',
    available: true,
    description: 'Render the editing plan to an MP4 (H.264 video, AAC audio) and manage the finished videos.',
  },
]

export function getStep(n) {
  return WORKFLOW_STEPS.find((step) => step.n === n) ?? WORKFLOW_STEPS[0]
}

/** Photos whose stored file is no longer in the project folder. */
export function getMissingPhotoIds(project) {
  return project.photos.filter((photo) => photo.missing).map((photo) => photo.id)
}

export function isMusicMissing(project) {
  return Boolean(project.music?.missing)
}

/** 'complete' | 'attention' | 'incomplete' | 'optional' | 'upcoming' */
export function getStepStatus(step, project) {
  if (!step.available) return 'upcoming'
  switch (step.id) {
    case 'details':
      return validateProjectName(project.name) ? 'incomplete' : 'complete'
    case 'photos':
      if (getMissingPhotoIds(project).length) return 'attention'
      return project.photos.length >= MIN_PHOTOS_FOR_PLAN ? 'complete' : 'incomplete'
    case 'music':
      if (isMusicMissing(project)) return 'attention'
      return project.music ? 'complete' : 'incomplete'
    case 'output':
      return validateOutput(project.output).valid ? 'complete' : 'attention'
    case 'style':
      return 'complete'
    case 'preview':
      return project.planInfo ? 'optional' : 'incomplete'
    case 'export':
      return (project.exports ?? []).some((e) => !e.missing) ? 'complete' : 'incomplete'
    case 'analyze':
      if (!project.music || project.music.missing) return 'incomplete'
      return project.analysisInfo?.musicId === project.music.id ? 'complete' : 'incomplete'
    case 'plan': {
      const info = project.planInfo
      if (!info) return 'incomplete'
      return info.valid && info.inputsKey === planInputsKey(project) ? 'complete' : 'attention'
    }
    case 'director':
      return project.director.instructions.trim() ? 'complete' : 'optional'
    default:
      return 'incomplete'
  }
}
