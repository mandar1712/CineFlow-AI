// Director providers.
// - "rule-based" (default): local, instant, needs no API key.
// - "ai" (optional): Anthropic Claude interprets the instructions on this server, after the
//   user has consented. Its answer is checked and then planned by the same deterministic
//   planner, so every plan passes the same validatePlan() check. If the AI cannot be used
//   (network, key, refusal, bad answer), the rule-based director makes the plan instead and
//   the reason is reported.

import { getReadiness } from '../../shared/project.js'
import { analysisMatchesMusic } from '../../shared/audio/analyze.js'
import { validatePlan } from '../../shared/plan.js'
import { PlannerError, generatePlan, ruleBasedDirector, summarizePlan } from '../../shared/director/index.js'
import { HttpError } from '../lib/http.js'
import { AiDirectorError } from './aiDirector.js'

const PROVIDERS = ['rule-based', 'ai']

export function createDirectorService({ repo, ai = null, log = console }) {
  function listProviders() {
    const aiStatus = ai?.status() ?? { enabled: false, model: null, reason: 'Not available.' }
    return [
      { id: ruleBasedDirector.id, label: ruleBasedDirector.label, requiresApiKey: false, enabled: true },
      { id: 'ai', label: 'AI director (Anthropic Claude)', requiresApiKey: true, enabled: aiStatus.enabled, model: aiStatus.model, reason: aiStatus.reason },
    ]
  }

  async function loadInputs(projectId) {
    const project = await repo.require(projectId)
    const readiness = getReadiness(project)
    const missing = readiness.filter((item) => !item.ok)
    if (missing.length) {
      throw new HttpError(409, 'NOT_READY', `The project is not ready: ${missing.map((m) => m.detail).join('; ')}.`, missing)
    }
    // Use the music analysis only if it was made from the current music file.
    const stored = await repo.readAnalysis(project.id)
    const analysis = analysisMatchesMusic(stored, project.music) ? stored : null
    return { project, analysis }
  }

  /** Generates, validates and saves a plan for a project. */
  async function generate(projectId, { provider = 'rule-based', consent = false } = {}) {
    if (!PROVIDERS.includes(provider)) throw new HttpError(400, 'UNKNOWN_PROVIDER', `Unknown director provider "${String(provider).slice(0, 40)}".`)
    if (provider === 'ai') {
      if (!ai?.status().enabled) throw new HttpError(409, 'AI_NOT_CONFIGURED', ai?.status().reason ?? 'The AI director is not available.')
      if (consent !== true) {
        throw new HttpError(400, 'CONSENT_REQUIRED', 'The AI director sends your instructions to Anthropic. Allow this first (in Settings or next to the Generate button).')
      }
    }
    const { project, analysis } = await loadInputs(projectId)

    let interpretation = null
    let used = { provider: 'rule-based', requested: provider }
    if (provider === 'ai') {
      if (!project.director.instructions.trim()) {
        used.fallback = { code: 'NO_INSTRUCTIONS', message: 'There are no Director instructions to send, so nothing was sent to the AI.' }
      } else {
        try {
          const result = await ai.interpret(project, { analysis })
          interpretation = result.interpretation
          used = { provider: 'ai', requested: 'ai', model: result.model, usage: result.usage }
        } catch (error) {
          if (!(error instanceof AiDirectorError)) throw error
          if (error.code === 'BUSY') throw new HttpError(409, 'BUSY', error.message)
          log.warn?.(`[cineflow] AI director unavailable (${error.code}); using the rule-based director.`)
          used.fallback = { code: error.code, message: error.message }
        }
      }
    }

    let plan
    try {
      plan = generatePlan(project, { analysis, interpretation, now: Date.now() })
    } catch (error) {
      if (error instanceof PlannerError) throw new HttpError(422, error.code, error.message)
      throw error
    }
    if (interpretation) {
      plan = {
        ...plan,
        generator: { ...plan.generator, type: 'ai', provider: 'anthropic', model: used.model },
        interpretation: { ...plan.interpretation, ai: interpretation.accepted },
      }
    } else if (used.fallback) {
      const note = { type: 'info', message: `AI director not used: ${used.fallback.message} The rule-based director made this plan instead.`, source: 'AI director' }
      plan = { ...plan, notes: [note, ...plan.notes].slice(0, 100) }
    }

    const validation = validatePlan(plan, { project })
    if (!validation.valid) throw new HttpError(500, 'INVALID_PLAN', 'The director produced an invalid plan.', validation.errors)
    const saved = await repo.writePlan(project.id, { ...plan, projectId: project.id, savedAt: Date.now() })
    return { plan: saved, validation, planInfo: summarizePlan(saved, project), director: used }
  }

  /** Exactly what the AI director would send for a project (for the consent screen). */
  async function aiPreview(projectId) {
    const project = await repo.require(projectId)
    const stored = await repo.readAnalysis(project.id)
    const analysis = analysisMatchesMusic(stored, project.music) ? stored : null
    if (!ai) return { enabled: false, reason: 'Not available.' }
    const { enabled, provider, providerLabel, model, reason, context, instructions } = ai.preview(project, analysis)
    return { enabled, provider, providerLabel, model, reason, context, instructions }
  }

  return { generate, listProviders, aiPreview }
}
