import { BUILT_IN_TEMPLATES } from '../../shared/templates.js'
import EmptyState from '../components/EmptyState.jsx'
import { useDialogs, useToast } from '../components/feedbackContext.js'
import TemplateCard from '../features/templates/TemplateCard.jsx'
import { navigate } from '../hooks/useHashRoute.js'
import { useStore } from '../hooks/useStore.js'
import { deletePreset, presetsStore } from '../services/presetsStore.js'
import { ROUTES } from '../utils/routes.js'

export default function TemplatesPage() {
  const presets = useStore(presetsStore)
  const { confirm } = useDialogs()
  const toast = useToast()

  async function handleDelete(preset) {
    const ok = await confirm({
      title: `Delete preset “${preset.name}”?`,
      message: 'Projects that already used this preset keep their settings.',
      confirmLabel: 'Delete preset',
      tone: 'danger',
    })
    if (!ok) return
    deletePreset(preset.id)
    toast('Preset deleted', { tone: 'info' })
  }

  return (
    <div className="page">
      <header className="page-header">
        <div className="page-header__text">
          <span className="eyebrow">Presets</span>
          <h1>Templates</h1>
          <p>
            A template pre-fills the editing style, the AI Director instructions and a suggested output format. Everything stays
            editable after you create the project.
          </p>
        </div>
      </header>

      <div className="template-grid">
        {BUILT_IN_TEMPLATES.map((template) => (
          <TemplateCard key={template.id} {...template} onUse={() => navigate(`${ROUTES.newProject}?template=${template.id}`)} />
        ))}
      </div>

      <section className="section">
        <div className="section__head">
          <div>
            <h2>My presets</h2>
            <p>Saved from the AI Director step with “Save as preset”.</p>
          </div>
        </div>
        {presets.length === 0 ? (
          <EmptyState icon="bookmark" title="No saved presets">
            Open a project, go to the Custom AI Director step and choose “Save as preset” to reuse your style and instructions.
          </EmptyState>
        ) : (
          <div className="template-grid">
            {presets.map((preset) => (
              <TemplateCard
                key={preset.id}
                name={preset.name}
                director={preset.director}
                onUse={() => navigate(`${ROUTES.newProject}?preset=${preset.id}`)}
                onDelete={() => handleDelete(preset)}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
