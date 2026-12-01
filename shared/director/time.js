// Time expressions used in director instructions: "0:15", "15s", "15 seconds",
// "two seconds", "1.5 sec", "halfway", "in the middle".

const NUMBER_WORDS = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  half: 0.5,
}

const NUMBER = `(\\d+(?:\\.\\d+)?|${Object.keys(NUMBER_WORDS).join('|')})`
const UNIT = '(?:s|sec|secs|second|seconds)\\b'

/** Matches "0:15" / "1:05" style timecodes. */
export const TIMECODE_RE = /\b(\d{1,2}):([0-5]\d)\b/
/** Matches "15s", "15 seconds", "two seconds", "a second", "1.5 sec". */
export const DURATION_RE = new RegExp(`\\b${NUMBER}\\s*-?\\s*${UNIT}`, 'i')
const DURATION_RE_GLOBAL = new RegExp(DURATION_RE.source, 'gi')

export function wordToNumber(token) {
  const value = Number(token)
  if (Number.isFinite(value)) return value
  return NUMBER_WORDS[String(token).toLowerCase()] ?? NaN
}

/** First time value in `text` (timecode or duration), in seconds, or null. */
export function findTime(text) {
  const code = text.match(TIMECODE_RE)
  const dur = text.match(DURATION_RE)
  const codeIndex = code ? code.index : Infinity
  const durIndex = dur ? dur.index : Infinity
  if (codeIndex === Infinity && durIndex === Infinity) return null
  if (codeIndex <= durIndex) return Number(code[1]) * 60 + Number(code[2])
  const value = wordToNumber(dur[1])
  return Number.isFinite(value) ? value : null
}

/** All duration values ("3 seconds") in order of appearance. */
export function findDurations(text) {
  return [...text.matchAll(DURATION_RE_GLOBAL)].map((m) => wordToNumber(m[1])).filter(Number.isFinite)
}

/** Relative positions such as "halfway" or "in the middle" → fraction of the video, or null. */
export function findRelativePosition(text) {
  if (/\b(halfway|half way|in the middle|middle of the (video|song|track)|midway|mid-way|midpoint)\b/.test(text)) return 0.5
  if (/\b(a|one) third of the way\b/.test(text)) return 1 / 3
  if (/\btwo thirds of the way\b/.test(text)) return 2 / 3
  if (/\b(a )?quarter of the way\b/.test(text)) return 0.25
  if (/\bthree quarters of the way\b/.test(text)) return 0.75
  return null
}

/** "m:ss" with tenths when they are not zero: 75.5 → "1:15.5", 9.985 → "0:10". */
export function formatTimecode(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '–:––'
  // Round to tenths first so 9.96 carries over to 0:10 instead of showing 0:09.0.
  const totalTenths = Math.round(seconds * 10)
  const whole = Math.floor(totalTenths / 10)
  const tenths = totalTenths % 10
  const m = Math.floor(whole / 60)
  const s = whole % 60
  return `${m}:${String(s).padStart(2, '0')}${tenths ? `.${tenths}` : ''}`
}
