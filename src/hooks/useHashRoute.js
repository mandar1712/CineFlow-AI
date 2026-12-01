import { useSyncExternalStore } from 'react'
import { matchRoute, splitHash } from '../utils/routes.js'

function subscribe(callback) {
  window.addEventListener('hashchange', callback)
  return () => window.removeEventListener('hashchange', callback)
}

function getHash() {
  return window.location.hash
}

let cachedHash = null
let cachedRoute = null

function resolve(hash) {
  if (hash !== cachedHash) {
    const { path, query } = splitHash(hash)
    cachedHash = hash
    cachedRoute = { path, query, ...matchRoute(path) }
  }
  return cachedRoute
}

/** Current route: { path, query, name, params }. */
export function useHashRoute() {
  const hash = useSyncExternalStore(subscribe, getHash)
  return resolve(hash)
}

export function navigate(to, { replace = false } = {}) {
  const target = `#${to.startsWith('/') ? to : `/${to}`}`
  if (replace) {
    window.history.replaceState(null, '', target)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else {
    window.location.hash = target
  }
}
