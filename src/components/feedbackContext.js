import { createContext, useContext } from 'react'

export const DialogContext = createContext(null)
export const ToastContext = createContext(null)

/** confirm({ title, message, confirmLabel, tone }) -> Promise<boolean>; prompt({...}) -> Promise<string|null> */
export function useDialogs() {
  const value = useContext(DialogContext)
  if (!value) throw new Error('useDialogs must be used inside <DialogProvider>')
  return value
}

/** toast(message, { tone: 'ok' | 'error' | 'info' }) */
export function useToast() {
  const value = useContext(ToastContext)
  if (!value) throw new Error('useToast must be used inside <ToastProvider>')
  return value
}
