import { useSyncExternalStore } from 'react'

// A shared minute-resolution clock so relative times ("5 min ago") stay fresh
// without calling Date.now() during render.
let now = Date.now()
const listeners = new Set()
let timer = null

function subscribe(listener) {
  listeners.add(listener)
  if (!timer) {
    now = Date.now()
    timer = window.setInterval(() => {
      now = Date.now()
      listeners.forEach((l) => l())
    }, 30_000)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && timer) {
      window.clearInterval(timer)
      timer = null
    }
  }
}

function getSnapshot() {
  return now
}

export function useClock() {
  return useSyncExternalStore(subscribe, getSnapshot)
}

/** Call after a user action so freshly-updated items read "Just now". */
export function touchClock() {
  now = Date.now()
  listeners.forEach((l) => l())
}
