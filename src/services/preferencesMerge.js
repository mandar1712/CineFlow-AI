// How this browser's settings and presets combine with the copy kept by the server.
//
// - The server copy wins once a browser has synced, so changes made in the app window show
//   up in the browser and the other way round, and deleted presets stay deleted.
// - The first time a browser syncs, nothing it already has is lost: its settings are used if
//   the server has none, and its presets are added to the server's.

/**
 * @param {{ server: {settings?, presets?}|null, local: {settings, presets, hasSettings, hasPresets}, firstSync: boolean }} input
 * @returns {{ settings, presets, push: boolean }} what to use, and whether to save it to the server
 */
export function mergePreferences({ server, local, firstSync }) {
  if (!server) {
    // Nothing on the server yet: upload what this browser has, if the user ever changed anything.
    return { settings: local.settings, presets: local.presets, push: Boolean(local.hasSettings || local.hasPresets) }
  }
  let push = false
  let settings = server.settings
  if (settings === undefined) {
    settings = local.settings
    push = push || Boolean(firstSync && local.hasSettings)
  }
  let presets = Array.isArray(server.presets) ? server.presets : []
  if (firstSync && local.hasPresets) {
    const known = new Set(presets.map((p) => p?.id))
    const added = local.presets.filter((p) => !known.has(p.id))
    if (added.length) {
      presets = [...presets, ...added]
      push = true
    }
  }
  return { settings, presets, push }
}
