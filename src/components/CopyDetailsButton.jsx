import { useToast } from './feedbackContext.js'
import Icon from './Icon.jsx'

/** Copies technical details (for reporting a problem) to the clipboard. */
export default function CopyDetailsButton({ details, label = 'Copy details' }) {
  const toast = useToast()
  async function copy() {
    const text = typeof details === 'string' ? details : JSON.stringify(details, null, 2)
    try {
      await navigator.clipboard.writeText(text)
      toast('Details copied to the clipboard', { tone: 'info' })
    } catch {
      toast('Could not access the clipboard.', { tone: 'error' })
    }
  }
  return (
    <button type="button" className="btn btn--sm btn--ghost" onClick={copy}>
      <Icon name="copy" size={14} />
      {label}
    </button>
  )
}
