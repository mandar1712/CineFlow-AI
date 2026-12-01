import { useEffect, useMemo, useRef, useState } from 'react'
import { DialogContext } from './feedbackContext.js'

let requestCounter = 0

function DialogView({ request, onClose }) {
  const ref = useRef(null)
  const [value, setValue] = useState(request.defaultValue ?? '')
  const [showError, setShowError] = useState(false)
  const isPrompt = request.kind === 'prompt'
  const error = isPrompt ? request.validate?.(value) ?? null : null
  const cancelResult = isPrompt ? null : false

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      if (dialog?.open) dialog.close()
    }
  }, [])

  function handleSubmit(event) {
    event.preventDefault()
    if (isPrompt) {
      if (error) {
        setShowError(true)
        return
      }
      onClose(value.trim())
    } else {
      onClose(true)
    }
  }

  const danger = request.tone === 'danger'

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault()
        onClose(cancelResult)
      }}
    >
      <form onSubmit={handleSubmit}>
        <div className="dialog__body">
          <h2 id="dialog-title">{request.title}</h2>
          {request.message ? <p>{request.message}</p> : null}
          {isPrompt ? (
            <label className="field">
              <span className="field__label">{request.label ?? 'Name'}</span>
              <input
                className="input"
                value={value}
                maxLength={request.maxLength ?? 120}
                autoFocus
                aria-invalid={showError && Boolean(error)}
                onChange={(event) => setValue(event.target.value)}
                onFocus={(event) => event.target.select()}
              />
              {showError && error ? <span className="field__error">{error}</span> : null}
            </label>
          ) : null}
        </div>
        <div className="dialog__actions">
          <button type="button" className="btn btn--ghost" onClick={() => onClose(cancelResult)} autoFocus={danger}>
            {request.cancelLabel ?? 'Cancel'}
          </button>
          <button type="submit" className={`btn ${danger ? 'btn--danger' : 'btn--primary'}`} autoFocus={!danger && !isPrompt}>
            {request.confirmLabel ?? (isPrompt ? 'Save' : 'Confirm')}
          </button>
        </div>
      </form>
    </dialog>
  )
}

export default function DialogProvider({ children }) {
  const [request, setRequest] = useState(null)

  const api = useMemo(() => {
    const open = (kind, options) =>
      new Promise((resolve) => {
        requestCounter += 1
        setRequest({ ...options, kind, resolve, key: requestCounter })
      })
    return {
      confirm: (options) => open('confirm', options),
      prompt: (options) => open('prompt', options),
    }
  }, [])

  function handleClose(result) {
    request?.resolve(result)
    setRequest(null)
  }

  return (
    <DialogContext.Provider value={api}>
      {children}
      {request ? <DialogView key={request.key} request={request} onClose={handleClose} /> : null}
    </DialogContext.Provider>
  )
}
