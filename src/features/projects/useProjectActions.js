import { useDialogs, useToast } from '../../components/feedbackContext.js'
import { validateProjectName } from '../../../shared/project.js'
import { navigate } from '../../hooks/useHashRoute.js'
import { forgetPlan } from '../../services/planStore.js'
import { deleteProject, duplicateProject, renameProject } from '../../services/projectsStore.js'
import { ROUTES, projectPath } from '../../utils/routes.js'

/** Rename / duplicate / delete with confirmation dialogs and feedback toasts. */
export function useProjectActions() {
  const { confirm, prompt } = useDialogs()
  const toast = useToast()

  async function rename(project) {
    const name = await prompt({
      title: 'Rename project',
      label: 'Project name',
      defaultValue: project.name,
      confirmLabel: 'Rename',
      validate: validateProjectName,
    })
    if (!name || name === project.name) return
    renameProject(project.id, name)
    toast('Project renamed')
  }

  async function duplicate(project, { open = false } = {}) {
    try {
      const copy = await duplicateProject(project.id)
      toast(`Created “${copy.name}”`)
      if (open) navigate(projectPath(copy.id, copy.currentStep))
    } catch (error) {
      toast(`Could not duplicate the project: ${error.message}`, { tone: 'error' })
    }
  }

  async function remove(project, { leave = false } = {}) {
    const ok = await confirm({
      title: `Delete “${project.name}”?`,
      message:
        'The project folder, including its settings, instructions and the copies of its photos and music, will be permanently deleted. Your original files are not affected.',
      confirmLabel: 'Delete project',
      tone: 'danger',
    })
    if (!ok) return
    // Leave the editor first so it never renders a "not found" state for the deleted project.
    if (leave) navigate(ROUTES.projects, { replace: true })
    try {
      await deleteProject(project.id)
      forgetPlan(project.id)
      toast('Project deleted', { tone: 'info' })
    } catch (error) {
      toast(`Could not delete the project: ${error.message}`, { tone: 'error' })
    }
  }

  return { rename, duplicate, remove }
}
