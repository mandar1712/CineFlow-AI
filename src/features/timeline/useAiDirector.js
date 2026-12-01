import { useStore } from '../../hooks/useStore.js'
import { serverStore } from '../../services/serverStore.js'
import { settingsStore } from '../../services/settingsStore.js'

/** The AI director's status from the server health report (never contains the key). */
export function useAiDirector() {
  const { health } = useStore(serverStore)
  const settings = useStore(settingsStore)
  const ai = health?.directors?.find((d) => d.id === 'ai') ?? null
  const available = Boolean(ai?.enabled)
  const provider = available && settings.ai.provider === 'ai' ? 'ai' : 'rule-based'
  return { ai, available, provider, consent: settings.ai.consent, canGenerate: provider === 'rule-based' || settings.ai.consent }
}
