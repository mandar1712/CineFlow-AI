import { useCallback, useMemo, useState } from 'react'
import { ToastContext } from './feedbackContext.js'
import Icon from './Icon.jsx'

let toastCounter = 0
const ICONS = { ok: 'check', error: 'alert', info: 'info' }

export default function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])

  const dismiss = useCallback((id) => {
    setToasts((list) => list.filter((toast) => toast.id !== id))
  }, [])

  const toast = useCallback(
    (message, { tone = 'ok', duration = 3600 } = {}) => {
      toastCounter += 1
      const id = toastCounter
      setToasts((list) => [...list.slice(-3), { id, message, tone }])
      window.setTimeout(() => dismiss(id), duration)
      return id
    },
    [dismiss],
  )

  const value = useMemo(() => toast, [toast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((item) => (
          <div key={item.id} className={`toast toast--${item.tone}`}>
            <Icon name={ICONS[item.tone] ?? 'info'} size={17} />
            <span className="toast__text">{item.message}</span>
            <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => dismiss(item.id)}>
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
