import { useSyncExternalStore } from 'react'

/** Subscribes a component to a store created with createPersistentStore or createMediaStore. */
export function useStore(store) {
  return useSyncExternalStore(store.subscribe, store.getState)
}

export function useStoreStatus(store) {
  return useSyncExternalStore(store.subscribe, store.getStatus)
}
