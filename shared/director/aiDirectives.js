// Checks what an AI provider proposes before anything reaches the planner.
//
// The AI never writes a plan, a filter or a command. It returns a short list of settings
// from a fixed vocabulary (below), plus titles and notes. Every value is checked against
// that vocabulary and its limits here; anything else is dropped and reported. The result
// has the same shape as parseInstructions(), so the same deterministic planner and the
// same validatePlan() check produce the plan whichever director was used.

import { LOOKS } from '../plan.js'
import { MIN_HOLD } from './layout.js'
import { LOOK_LABELS, MOTION_LABELS, PACE_LABELS, SCOPE_LABELS, TRANSITION_LABELS, emptyDirectives } from './parse.js'
import { formatTimecode } from './time.js'

export const AI_RESULT_VERSION = 'ai-1'

export const AI_LIMITS = { settings: 60, titles: 10, notes: 20, source: 200, message: 300, title: 120 }

const SECTION_PACES = ['slow', 'medium', 'fast', 'faster']
const TRANSITION_PREFS = ['crossfade', 'fade-black', 'zoom', 'slide', 'wipe', 'circle', 'flash', 'blur', 'cut', 'dynamic']
const MOTION_PREFS = ['zoom-in', 'zoom-out', 'ken-burns', 'pan', 'none']
const SCOPES = ['global', 'opening', 'buildUp', 'drop', 'ending']

const enumSpec = (values, description) => ({ kind: 'enum', values, description })
const numberSpec = (min, max, description) => ({ kind: 'number', min, max, description })
const boolSpec = (description) => ({ kind: 'bool', description })

/**
 * The complete vocabulary an AI provider may use. Ranges given as functions depend on the
 * video duration. The descriptions are sent to the AI so it knows what each setting does.
 */
export const AI_SETTINGS = {
  'global.pace': enumSpec([...SECTION_PACES, 'accelerating'], 'Pace of the whole video. "accelerating" = gradually speeding up.'),
  'opening.pace': enumSpec(SECTION_PACES, 'Pace of the opening section.'),
  'drop.pace': enumSpec(SECTION_PACES, 'Pace after the beat drop.'),
  'ending.pace': enumSpec(SECTION_PACES, 'Pace of the ending section.'),
  ...Object.fromEntries(
    SCOPES.flatMap((scope) => [
      [`${scope}.transition`, enumSpec(TRANSITION_PREFS, `Transition style for ${scope === 'global' ? 'the whole video' : `the ${SCOPE_LABELS[scope].toLowerCase()} section`}.`)],
      [`${scope}.transitionSpeed`, enumSpec(['quick', 'smooth'], 'Shorter ("quick") or longer ("smooth") transitions.')],
      [`${scope}.motion`, enumSpec(MOTION_PREFS, 'Camera motion on photos.')],
      [`${scope}.motionIntensity`, enumSpec(['low', 'high'], 'Subtle ("low") or dramatic ("high") motion.')],
    ]),
  ),
  'global.holdEach': numberSpec(MIN_HOLD, (d) => d, 'Show every photo for exactly this many seconds.'),
  'opening.fadeFromBlack': boolSpec('Fade the video in from black.'),
  'opening.fadeInDuration': numberSpec(0.1, 10, 'Length of the fade from black, in seconds.'),
  'opening.holdFirst': numberSpec(MIN_HOLD, (d) => d / 2, 'Show the first photo for this many seconds.'),
  'opening.until': numberSpec(0.5, (d) => d - 0.5, 'The opening section ends at this time (seconds).'),
  'buildUp.requested': boolSpec('Add a build-up section whose pace gradually increases before the drop.'),
  'drop.requested': boolSpec('Add a beat drop: a switch to a faster section.'),
  'drop.at': numberSpec(0.5, (d) => d - 0.5, 'Time of the beat drop in seconds (only if the user gave a time).'),
  'drop.relative': numberSpec(0.05, 0.95, 'Position of the drop as a fraction of the video (0.5 = halfway).'),
  'ending.style': enumSpec(['fade-out', 'hard-cut'], 'How the video ends.'),
  'ending.fadeOutDuration': numberSpec(0.1, 10, 'Length of the final fade out, in seconds.'),
  'ending.holdLast': numberSpec(MIN_HOLD, (d) => d / 2, 'Show the last photo for this many seconds.'),
  'ending.lastSeconds': numberSpec(0.5, (d) => d - 0.5, 'The ending section covers the last N seconds.'),
  sync: enumSpec(['strict', 'relaxed', 'cinematic'], 'Beat sync: cuts on beats (strict), roughly on beats (relaxed), or ignoring beats (cinematic).'),
  letterbox: boolSpec('Cinematic black bars at the top and bottom.'),
  look: enumSpec(LOOKS.map((l) => l.id), 'Colour look of the whole video.'),
  vignette: numberSpec(0, 1, 'Darkened corners, 0 (none) to 1 (strong). 0.3 subtle, 0.5 normal, 0.85 strong.'),
  grain: numberSpec(0, 1, 'Film grain, 0 (none) to 1 (heavy). 0.25 light, 0.45 normal, 0.75 heavy.'),
  brightness: numberSpec(-0.3, 0.3, 'Brightness change, 0 = unchanged.'),
  contrast: numberSpec(0.5, 1.6, 'Contrast, 1 = unchanged.'),
  saturation: numberSpec(0, 1.6, 'Colour saturation, 1 = unchanged, 0 = black and white.'),
  'audio.fadeIn': numberSpec(0, 10, 'Music fade-in length in seconds.'),
  'audio.fadeOut': numberSpec(0, 10, 'Music fade-out length in seconds.'),
  'audio.startOffset': numberSpec(0, 3600, 'Start the music from this time in the track (seconds).'),
}

/** JSON Schema of the AI's answer (used with structured outputs; limits are checked here, not by the schema). */
export const AI_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['settings', 'titles', 'notes'],
  properties: {
    settings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['setting', 'value', 'source'],
        properties: {
          setting: { type: 'string', enum: Object.keys(AI_SETTINGS) },
          value: { type: 'string' },
          source: { type: 'string' },
        },
      },
    },
    titles: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'position', 'time', 'source'],
        properties: {
          text: { type: 'string' },
          position: { type: 'string', enum: ['start', 'end', 'at-time'] },
          time: { type: 'number' },
          source: { type: 'string' },
        },
      },
    },
    notes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'message', 'source'],
        properties: {
          type: { type: 'string', enum: ['unsupported', 'ambiguous', 'info'] },
          message: { type: 'string' },
          source: { type: 'string' },
        },
      },
    },
  },
}

// Control characters, zero-width characters, line/paragraph separators and bidi overrides.
const hex = (code) => `\\u${code.toString(16).padStart(4, '0')}`
const UNSAFE_CHARS = new RegExp(
  `[${[[0x00, 0x1f], [0x7f, 0x9f], [0x200b, 0x200f], [0x2028, 0x202e], [0x2066, 0x2069]].map(([a, b]) => `${hex(a)}-${hex(b)}`).join('')}]`,
  'g',
)

/** Plain text, single line, no control characters, limited length. */
export function cleanText(value, max) {
  if (typeof value !== 'string') return ''
  return value
    .normalize('NFC')
    .replace(UNSAFE_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

const comparable = (text) => cleanText(text, 10000).toLowerCase().replace(/[“”"‘’'`]/g, '')

function parseValue(spec, raw, duration) {
  const text = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' || typeof raw === 'boolean' ? String(raw) : null
  if (text == null) return { ok: false }
  if (spec.kind === 'enum') return spec.values.includes(text) ? { ok: true, value: text } : { ok: false }
  if (spec.kind === 'bool') return text === 'true' ? { ok: true, value: true } : text === 'false' ? { ok: true, value: false } : { ok: false }
  if (!/^-?\d{1,6}(\.\d{1,6})?$/.test(text)) return { ok: false }
  const value = Number(text)
  const min = typeof spec.min === 'function' ? spec.min(duration) : spec.min
  const max = typeof spec.max === 'function' ? spec.max(duration) : spec.max
  if (!Number.isFinite(value) || value < min - 1e-9 || value > max + 1e-9) return { ok: false, outOfRange: true, min, max }
  return { ok: true, value: Math.round(value * 1000) / 1000 }
}

function label(setting, value, duration) {
  const [scope, key] = setting.includes('.') ? setting.split('.') : ['global', setting]
  switch (key) {
    case 'pace':
      return PACE_LABELS[value]
    case 'transition':
      return TRANSITION_LABELS[value]
    case 'transitionSpeed':
      return value === 'quick' ? 'Quick transitions' : 'Smooth, longer transitions'
    case 'motion':
      return MOTION_LABELS[value]
    case 'motionIntensity':
      return value === 'low' ? 'Subtle motion' : 'Dramatic motion'
    case 'holdEach':
      return `Show each photo for ${value}s`
    case 'fadeFromBlack':
      return value ? 'Fade in from black' : 'No fade from black'
    case 'fadeInDuration':
      return `Fade in over ${value}s`
    case 'fadeIn':
      return `Music fades in over ${value}s`
    case 'fadeOut':
      return `Music fades out over ${value}s`
    case 'startOffset':
      return `Music starts from ${formatTimecode(value)} of the track`
    case 'holdFirst':
      return `Hold the first photo for ${value}s`
    case 'holdLast':
      return `Hold the last photo for ${value}s`
    case 'until':
      return `Opening lasts ${formatTimecode(value)}`
    case 'requested':
      return scope === 'drop' ? (value ? 'Beat drop requested' : 'No beat drop') : value ? 'Build-up requested (pace gradually increases)' : 'No build-up'
    case 'at':
      return `Drop at ${formatTimecode(value)}`
    case 'relative':
      return `Drop ${value === 0.5 ? 'halfway through' : `${Math.round(value * 100)}% of the way through`}`
    case 'style':
      return value === 'fade-out' ? 'End with a fade out' : 'End on a hard cut'
    case 'fadeOutDuration':
      return `Fade out over ${value}s`
    case 'lastSeconds':
      return `Ending covers the last ${value}s${duration ? ` (from ${formatTimecode(duration - value)})` : ''}`
    case 'sync':
      return value === 'cinematic' ? 'Timing ignores individual beats' : `Cuts follow the beat (${value} sync)`
    case 'letterbox':
      return value ? 'Cinematic letterbox bars' : 'No letterbox'
    case 'look':
      return value === 'none' ? 'Natural colours (no look)' : LOOK_LABELS[value]
    case 'vignette':
      return value === 0 ? 'No vignette' : `Vignette (${Math.round(value * 100)}%)`
    case 'grain':
      return value === 0 ? 'No film grain' : `Film grain (${Math.round(value * 100)}%)`
    case 'brightness':
      return value === 0 ? 'Normal brightness' : value > 0 ? 'Brighter' : 'Darker'
    case 'contrast':
      return value === 1 ? 'Normal contrast' : value > 1 ? 'Higher contrast' : 'Lower contrast'
    case 'saturation':
      return value === 0 ? 'Black and white' : value > 1 ? 'More vibrant colours' : value < 1 ? 'Muted colours' : 'Normal colours'
    default:
      return setting
  }
}

const round = (x) => Math.round(x * 100) / 100

/** "opening.holdFirst" -> "opening hold first" (for messages). */
function settingName(setting) {
  const [head, key] = setting.includes('.') ? setting.split('.') : [null, setting]
  const words = key.replace(/([A-Z])/g, ' $1').toLowerCase()
  if (!head || head === 'global') return words
  return `${head === 'audio' ? 'music' : SCOPE_LABELS[head].toLowerCase()} ${words}`
}

function scopeOf(setting) {
  const scope = setting.split('.')[0]
  return SCOPE_LABELS[scope] ? scope : 'global'
}

/** Applies one accepted setting to a directives object (same structure as the parser's). */
function apply(directives, setting, value, duration) {
  const [head, key] = setting.split('.')
  if (!key) {
    if (setting === 'sync') directives.sync = value
    else if (setting === 'letterbox') directives.letterbox = value
    else if (['look', 'vignette', 'grain'].includes(setting)) directives.effects[setting] = value
    else directives.adjustments[setting] = value
    return
  }
  if (head === 'audio') {
    directives.audio[key] = value
    return
  }
  if (head === 'ending' && key === 'lastSeconds') {
    directives.ending.lastSeconds = value
    directives.ending.from = duration - value
    return
  }
  directives[head][key] = value
  if (head === 'drop' && key !== 'requested') directives.drop.requested = true
}

/**
 * Turns an AI answer into a checked interpretation.
 * @param {unknown} raw  the AI's parsed JSON (untrusted)
 * @param {{ duration: number, instructions: string }} context
 * @returns {{ version, directives, understood, notes, clauseCount, accepted: { settings, titles } }}
 */
export function interpretAiResult(raw, { duration, instructions = '' }) {
  const directives = emptyDirectives()
  const understood = []
  const notes = []
  const accepted = { settings: [], titles: [] }
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const list = (value) => (Array.isArray(value) ? value : [])

  const rawSettings = list(input.settings)
  if (rawSettings.length > AI_LIMITS.settings) {
    notes.push({ type: 'info', message: `The AI proposed ${rawSettings.length} settings; only the first ${AI_LIMITS.settings} were considered.`, source: 'AI director' })
  }
  let ignored = 0
  const seen = new Map()
  for (const item of rawSettings.slice(0, AI_LIMITS.settings)) {
    const setting = typeof item?.setting === 'string' ? item.setting : ''
    const spec = Object.hasOwn(AI_SETTINGS, setting) ? AI_SETTINGS[setting] : null
    const source = cleanText(item?.source, AI_LIMITS.source) || 'AI director'
    if (!spec) {
      ignored += 1
      continue
    }
    const parsed = parseValue(spec, item.value, duration)
    if (!parsed.ok) {
      notes.push({
        type: 'ambiguous',
        message: parsed.outOfRange
          ? `The suggested ${settingName(setting)} was outside the allowed range (${round(parsed.min)}–${round(parsed.max)}) and was not applied.`
          : `The AI suggested an invalid value for the ${settingName(setting)}; it was not applied.`,
        source,
      })
      continue
    }
    if (seen.has(setting)) accepted.settings = accepted.settings.filter((s) => s.setting !== setting)
    seen.set(setting, parsed.value)
    accepted.settings.push({ setting, value: parsed.value, source })
  }
  if (ignored) notes.push({ type: 'info', message: `${ignored} unknown setting${ignored === 1 ? ' was' : 's were'} ignored.`, source: 'AI director' })

  for (const { setting, value, source } of accepted.settings) {
    apply(directives, setting, value, duration)
    const scope = scopeOf(setting)
    understood.push({ scope, scopeLabel: SCOPE_LABELS[scope], text: label(setting, value, duration), source })
  }
  if (directives.ending.from != null && directives.opening.until != null && directives.ending.from <= directives.opening.until) {
    notes.push({ type: 'ambiguous', message: 'The opening and ending overlap; the planner shortens them to fit.', source: 'Timing' })
  }

  // Titles: the text must come from the user's own instructions, so the AI cannot add words of its own.
  const haystack = comparable(instructions)
  for (const item of list(input.titles).slice(0, AI_LIMITS.titles)) {
    const text = cleanText(item?.text, AI_LIMITS.title)
    const source = cleanText(item?.source, AI_LIMITS.source) || 'AI director'
    if (!text) continue
    if (!haystack.includes(comparable(text))) {
      notes.push({ type: 'ambiguous', message: `The AI suggested the title “${text}”, which is not in your instructions, so it was not added. Put the exact title text in quotes.`, source })
      continue
    }
    let at = item?.position === 'end' ? 'end' : 'start'
    if (item?.position === 'at-time') {
      const t = Number(item.time)
      if (Number.isFinite(t) && t >= 0 && t < duration) at = Math.round(t * 1000) / 1000
      else notes.push({ type: 'ambiguous', message: `The time for the title “${text}” is outside the video, so it is shown at the start.`, source })
    }
    directives.titles.push({ text, at, source })
    accepted.titles.push({ text, at, source })
    understood.push({
      scope: typeof at === 'number' ? 'global' : at === 'end' ? 'ending' : 'opening',
      scopeLabel: SCOPE_LABELS[typeof at === 'number' ? 'global' : at === 'end' ? 'ending' : 'opening'],
      text: `Title “${text}” ${typeof at === 'number' ? `at ${formatTimecode(at)}` : at === 'end' ? 'at the end' : 'at the start'}`,
      source,
    })
  }

  for (const item of list(input.notes).slice(0, AI_LIMITS.notes)) {
    const type = ['unsupported', 'ambiguous', 'info'].includes(item?.type) ? item.type : null
    const message = cleanText(item?.message, AI_LIMITS.message)
    if (type && message) notes.push({ type, message, source: cleanText(item?.source, AI_LIMITS.source) || 'AI director' })
  }

  return { version: AI_RESULT_VERSION, directives, understood, notes, clauseCount: accepted.settings.length + accepted.titles.length, accepted }
}

/** Rebuilds the interpretation stored in an AI plan (re-checked, since saved plans are untrusted too). */
export function interpretationFromPlan(plan, { duration, instructions }) {
  const stored = plan?.interpretation?.ai
  if (plan?.generator?.type !== 'ai' || !stored || typeof stored !== 'object') return null
  const settings = Array.isArray(stored.settings) ? stored.settings.map((s) => ({ ...s, value: String(s?.value) })) : []
  const titles = Array.isArray(stored.titles)
    ? stored.titles.map((t) => ({ text: t?.text, source: t?.source, position: typeof t?.at === 'number' ? 'at-time' : t?.at === 'end' ? 'end' : 'start', time: typeof t?.at === 'number' ? t.at : 0 }))
    : []
  return interpretAiResult({ settings, titles, notes: [] }, { duration, instructions })
}
