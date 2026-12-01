// Rule-based instruction parser for the Custom AI Director.
//
// It is deliberately conservative: every clause is either mapped to concrete,
// supported directives (reported in `understood`) or reported back as unsupported,
// ambiguous or not understood (in `notes`). Nothing is silently ignored.

import { DURATION_RE, findDurations, findRelativePosition, findTime, formatTimecode, wordToNumber } from './time.js'

export const PARSER_VERSION = '2'

export const SCOPE_LABELS = {
  global: 'Whole video',
  opening: 'Opening',
  buildUp: 'Build-up',
  drop: 'Drop',
  ending: 'Ending',
}

export const PACE_LABELS = { slow: 'slow pace', medium: 'medium pace', fast: 'fast pace', faster: 'even faster pace', accelerating: 'gradually speeding up' }
export const TRANSITION_LABELS = { crossfade: 'crossfades', 'fade-black': 'fades through black', zoom: 'zoom transitions', slide: 'slide transitions', wipe: 'wipe transitions', circle: 'circle reveals', flash: 'flashes to white', blur: 'blur transitions', cut: 'hard cuts', dynamic: 'mixed transitions' }
export const LOOK_LABELS = { warm: 'Warm, golden colour look', cool: 'Cool, blue colour look', vintage: 'Vintage film look', noir: 'Film noir look (high-contrast black and white)', 'teal-orange': 'Teal and orange cinematic colour grade' }
export const MOTION_LABELS = { 'zoom-in': 'zoom-in motion', 'zoom-out': 'zoom-out motion', 'ken-burns': 'Ken Burns pan and zoom', pan: 'panning motion', none: 'no motion (static photos)' }

/** Known requests CineFlow cannot do, with a helpful explanation for each. */
const UNSUPPORTED = [
  [/\bslow[- ]?mo(tion)?\b/, 'Slow motion needs video clips. CineFlow builds the edit from still photos.'],
  [/\b(video clips?|footage|videos)\b/, 'Only photos can be used in the edit, not video clips.'],
  [/\b(reverse|rewind|backwards)\b/, 'Playing photos in reverse is not supported. Reorder them in Step 2 instead.'],
  [/\b(detect|focus on|recogni[sz]e|find|zoom (in )?on|centre on|center on|track)\b.*\b(faces?|people|person|eyes|smiles?|kids|children|bride|groom|couple|subject)\b/, 'CineFlow cannot recognise faces or subjects in photos. Motion uses the whole photo.'],
  [/\b(widest|sharpest|brightest|darkest|best|nicest|most beautiful|favou?rite|happiest|funniest)\s+(?:\w+\s+)?(photo|shot|picture|image|one)s?\b/, 'CineFlow cannot judge photo content. Put that photo where you want it in Step 2.'],
  [/\b(sound effects?|sfx|whooshe?s?|voice[- ]?over|narration)\b/, 'Sound effects and voice-over are not supported. Only the music track is used.'],
  [/\b(lyrics?|vocals?|singer|chorus starts|verse)\b/, 'CineFlow cannot detect lyrics or song structure. Give a time instead, for example “drop at 0:15”.'],
  [/\b(stickers?|emojis?|gifs?|memes?)\b/, 'Stickers, emojis and GIFs are not supported. Text titles are.'],
  [/\b(split[- ]?screen|collage|picture[- ]in[- ]picture|side by side)\b/, 'Split screen and collages are not supported. One photo is shown at a time.'],
  [/\b(green ?screen|chroma ?key|background removal|remove the background)\b/, 'Background removal is not supported.'],
  [/\b(luts?|vhs|glitch(es|y)?|light leaks?|lens flares?|particles?|confetti|bokeh|sepia|cartoon|sketch|neon glow)\b/, 'This visual effect is not available. Supported looks: warm, cool, vintage, noir, teal and orange, black and white, vibrant, muted, brighter, darker, high contrast, vignette, film grain and letterbox.'],
  [/\b(3d|three[- ]d|parallax)\b/, '3D and parallax effects are not supported.'],
  [/\b(another|second|two|multiple|more) (songs|tracks|pieces of music)\b/, 'Only one music track per video is supported.'],
  [/\b(loop|repeat) the (music|song|track|audio)\b/, 'Looping the music is not supported yet. Choose a track at least as long as the video.'],
  [/\b(speed ramp(ing)?|time[- ]?lapse|hyper[- ]?lapse)\b/, 'Speed ramps and time-lapse need video clips.'],
  [/\b(camera shake|shake|shaky|spin(s|ning)?|rotat(e|es|ing|ion)|flip(s|ping)?|tilt(s|ing)?)\b/, 'This motion is not available. Supported: zoom in, zoom out, Ken Burns, pan and static.'],
  [/\b(skip the intro|the intro of the (song|track|music))\b/, 'CineFlow cannot find the song’s intro. Use “start the music at 0:20” to skip ahead.'],
]

const VAGUE = /\b(nice|good|great|beautiful|amazing|awesome|cool|epic|perfect|professional|stunning|lovely|pretty)\b/

const SPLIT_VERBS =
  'use|add|make|then|quick|quicker|fast|faster|slow|slower|after|before|end|ending|finish|start|begin|open|hold|put|place|show|fade|cut|cuts|zoom|pan|keep|go|switch|include|give|let|speed|build|drop|letterbox|apply|wipe|flash|circle'

function splitClauses(text) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?;])\s+|\n+|,?\s+(?:and\s+)?then\s+|;\s*/i)
    .flatMap((part) => part.split(new RegExp(`,?\\s+(?:and|but|while)\\s+(?=(?:${SPLIT_VERBS})\\b)|,\\s+(?=(?:${SPLIT_VERBS})\\b)`, 'i')))
    .map((part) => part.trim().replace(/[.!?;,]+$/, '').trim())
    .filter((part) => part.length > 1)
}

/** Extracts quoted text: "Summer 2026", “Summer 2026”, 'Summer 2026' or ‘Summer 2026’. */
function findQuoted(text) {
  const match = text.match(/["“”]([^"“”]{1,200})["“”]|(?<![\p{L}\d])'([^']{1,200})'(?![\p{L}\d])|‘([^’]{1,200})’/u)
  return match ? (match[1] ?? match[2] ?? match[3]).trim() : null
}

export function emptyDirectives() {
  const section = () => ({ pace: null, transition: null, transitionSpeed: null, motion: null, motionIntensity: null })
  return {
    global: { ...section(), holdEach: null },
    opening: { ...section(), fadeFromBlack: null, fadeInDuration: null, holdFirst: null, until: null },
    buildUp: { ...section(), requested: false },
    drop: { ...section(), requested: false, at: null, relative: null },
    ending: { ...section(), style: null, fadeOutDuration: null, holdLast: null, from: null },
    sync: null,
    titles: [],
    letterbox: null,
    adjustments: {},
    effects: { look: null, vignette: null, grain: null },
    audio: { fadeIn: null, fadeOut: null, startOffset: null },
  }
}

/**
 * Parses free-text director instructions.
 * @param {string} text
 * @param {{ duration?: number }} context  the video duration, used to check timestamps
 * @returns {{ directives, understood: Array<{scope, text, source}>, notes: Array<{type, message, source}> }}
 */
export function parseInstructions(text, { duration = null } = {}) {
  const directives = emptyDirectives()
  const understood = []
  const notes = []
  const setBy = new Map() // "opening.pace" -> { value, source }

  const note = (type, message, source) => notes.push({ type, message, source })
  const say = (scope, textValue, source) => understood.push({ scope, scopeLabel: SCOPE_LABELS[scope] ?? scope, text: textValue, source })

  function set(scope, key, value, source, label) {
    const path = `${scope}.${key}`
    const previous = setBy.get(path)
    if (previous && previous.value !== value) {
      note('ambiguous', `Conflicting instructions for ${SCOPE_LABELS[scope]?.toLowerCase() ?? scope} ${key.replace(/([A-Z])/g, ' $1').toLowerCase()}: “${previous.source}” and “${source}”. Using the later one.`, source)
    }
    setBy.set(path, { value, source })
    directives[scope][key] = value
    if (label) say(scope, label, source)
  }

  let dropTimeRejected = false
  function checkTime(seconds, source, what) {
    if (seconds == null) return null
    if (duration && seconds >= duration) {
      if (what === 'The drop') dropTimeRejected = true
      note('ambiguous', `${what} at ${formatTimecode(seconds)} is at or after the end of the ${formatTimecode(duration)} video, so it was ignored.`, source)
      return null
    }
    return seconds
  }

  const clauses = splitClauses(String(text ?? ''))
  let lastScope = 'global'

  for (const source of clauses) {
    let c = ` ${source.toLowerCase().replace(/[’]/g, "'")} `
    let handled = false

    // 1. Known unsupported requests
    for (const [re, message] of UNSUPPORTED) {
      if (re.test(c)) {
        note('unsupported', message, source)
        handled = true
        c = c.replace(re, ' ')
      }
    }

    // 2. Audio instructions (before scope detection: "start the music at 0:30" is not about the opening)
    const audioStart = c.match(/\b(?:start|begin|play) (?:the )?(?:music|song|track|audio) (?:at|from)\b([^,]*)/)
    if (audioStart) {
      const t = findTime(audioStart[1])
      if (t != null) {
        directives.audio.startOffset = t
        say('global', `Music starts from ${formatTimecode(t)} of the track`, source)
        handled = true
      } else {
        note('ambiguous', 'Give a time to start the music from, for example “start the music at 0:20”.', source)
        handled = true
      }
      c = c.replace(audioStart[0], ' ')
    }
    const musicFade = [...c.matchAll(/\bfade (?:the )?(?:music|song|track|audio) (in|out)\b|\b(?:music|song|track|audio) fades? (in|out)\b/g)]
    for (const m of musicFade) {
      const dir = m[1] ?? m[2]
      const seconds = findDurations(c)[0] ?? (dir === 'in' ? 1.5 : 2.5)
      directives.audio[dir === 'in' ? 'fadeIn' : 'fadeOut'] = Math.min(seconds, 10)
      say('global', `Music fades ${dir} over ${seconds}s`, source)
      handled = true
      c = c.replace(m[0], ' ')
    }

    // 3. Scope
    let scope = 'global'
    const firstRange = c.match(new RegExp(`\\b(?:the )?(?:first|opening)\\s+${DURATION_RE.source}`, 'i'))
    const lastRange = c.match(new RegExp(`\\b(?:the )?(?:last|final|closing)\\s+${DURATION_RE.source}`, 'i'))
    if (firstRange) {
      const seconds = checkTime(wordToNumber(firstRange[1]), source, 'The opening length')
      if (seconds != null) {
        set('opening', 'until', seconds, source, `Opening lasts ${formatTimecode(seconds)}`)
        scope = 'opening'
      }
      c = c.replace(firstRange[0], ' ')
    } else if (lastRange) {
      const seconds = wordToNumber(lastRange[1])
      if (duration && seconds >= duration) {
        note('ambiguous', `“Last ${seconds} seconds” covers the whole ${formatTimecode(duration)} video, so it was ignored.`, source)
      } else {
        set('ending', 'from', duration ? duration - seconds : null, source, `Ending covers the last ${seconds}s`)
        directives.ending.lastSeconds = seconds
        scope = 'ending'
      }
      c = c.replace(lastRange[0], ' ')
    } else if (/\bafter (?:the )?(?:beat )?drop\b|\bafter (it|that)\b/.test(c) && (/\bdrop\b/.test(c) || lastScope === 'drop' || directives.drop.requested)) {
      scope = 'drop'
    } else if (/\b(before|until|leading (up )?to|up to) (the )?(beat )?drop\b/.test(c)) {
      scope = directives.buildUp.requested || /\bbuild/.test(c) ? 'buildUp' : 'opening'
    } else if (/\b(beat drop|the drop|drop|chorus|climax|peak)\b/.test(c)) {
      scope = 'drop'
    } else if (/\b(build[- ]?up|build(s|ing)? up|build(s|ing)?\b|ramp(s|ing)? up|crescendo|gradually)\b/.test(c)) {
      scope = 'buildUp'
    } else if (/\bfrom the (start|beginning)\b|\bthroughout\b|\b(the )?whole (video|thing|edit)\b|\ball (the )?(way|photos)\b/.test(c)) {
      scope = 'global'
    } else if (/\b(end|ends|ending|finish|finishes|final|last (photo|shot|image|picture|frame)|outro|close|closing|conclude)\b/.test(c)) {
      scope = 'ending'
    } else if (/\b(start|starts|begin|begins|open|opens|opening|intro|beginning|first (photo|shot|image|picture|frame))\b/.test(c)) {
      scope = 'opening'
    }

    // Drop / build-up requests and drop timing (independent of the clause's main scope)
    if (/\b(beat drop|the drop|a drop|drop|chorus|climax)\b/.test(c) && !/\bafter (?:the )?(?:beat )?drop\b/.test(c) || (scope === 'drop' && !directives.drop.requested)) {
      if (!directives.drop.requested) say('drop', 'Beat drop requested', source)
      directives.drop.requested = true
      const dropTimeText = c.match(/\b(?:drop|chorus|climax)\b[^,]*/)?.[0] ?? ''
      const at = checkTime(findTime(dropTimeText.replace(DURATION_RE, (m) => (/\b(at|around|by|after)\b/.test(dropTimeText) ? m : ''))), source, 'The drop')
      const relative = findRelativePosition(dropTimeText)
      if (at != null && /\b(at|around|about|by|near|after|on)\b/.test(dropTimeText)) {
        set('drop', 'at', at, source, `Drop at ${formatTimecode(at)}`)
      } else if (relative != null) {
        set('drop', 'relative', relative, source, `Drop ${relative === 0.5 ? 'halfway through' : `${Math.round(relative * 100)}% of the way through`}`)
      }
      handled = true
    }
    if (/\b(build[- ]?up|build(s|ing)? up|build(s|ing)?\b|ramp(s|ing)? up|crescendo)\b/.test(c) || (/\bgradually\b/.test(c) && scope === 'buildUp')) {
      if (!directives.buildUp.requested) say('buildUp', 'Build-up requested (pace gradually increases)', source)
      directives.buildUp.requested = true
      handled = true
    }

    // 4. Holds
    const holdMatch = c.match(/\b(?:hold|holds|keep|linger(?:s|ing)? on|stay(?:s)? on|show) (?:on )?(?:the |each |every )?(first|opening|last|final|each|every)?\s*(?:photo|shot|image|picture|frame|one)?s?\b([^,]*)/)
    const eachMatch = c.match(/\b(each|every) (photo|shot|image|picture|frame)\b[^,]*/)
    if (holdMatch || eachMatch) {
      const which = holdMatch?.[1] ?? eachMatch?.[1] ?? null
      const seconds = findDurations(holdMatch ? holdMatch[0] : eachMatch[0])[0] ?? null
      if (which === 'first' || which === 'opening') {
        const value = seconds ?? 2.5
        if (seconds == null) note('info', 'No length given for the first photo; holding it for 2.5s.', source)
        set('opening', 'holdFirst', value, source, `Hold the first photo for ${value}s`)
        handled = true
      } else if (which === 'last' || which === 'final' || (which == null && scope === 'ending' && holdMatch)) {
        const value = seconds ?? 2.5
        if (seconds == null) note('info', 'No length given for the last photo; holding it for 2.5s.', source)
        set('ending', 'holdLast', value, source, `Hold the last photo for ${value}s`)
        handled = true
      } else if ((which === 'each' || which === 'every') && seconds != null) {
        set('global', 'holdEach', seconds, source, `Show each photo for ${seconds}s`)
        handled = true
      }
    }

    // 5. Fades of the whole video
    const slowFade = /\b(slow|slowly|gentle|soft|long|gradual)\W+(?:\w+\W+)?(fade|fades|fading)\b/.test(c)
    if (/\bfade(s|d)? (up |in )?from black\b|\bfade(s)? in\b|\bfading in\b/.test(c)) {
      set('opening', 'fadeFromBlack', true, source, `Fade in from black${slowFade ? ' (slow)' : ''}`)
      if (slowFade) directives.opening.fadeInDuration = 2
      handled = true
    }
    if (/\bfade(s|d)? (out|to black|away)\b|\bfading (out|away)\b/.test(c) && !/\bthrough black\b/.test(c)) {
      set('ending', 'style', 'fade-out', source, `End with a ${slowFade ? 'slow ' : ''}fade out`)
      if (slowFade) directives.ending.fadeOutDuration = 2.5
      handled = true
    }
    if (/\b(hard cut|abrupt(ly)?|sudden(ly)?|cut to black|smash cut)\b/.test(c) && (scope === 'ending' || /\bend/.test(c))) {
      set('ending', 'style', 'hard-cut', source, 'End on a hard cut')
      handled = true
    }

    // 6. Motion (before transitions: "slow zooms" is motion, "zoom transitions" is a transition)
    const motionScope = scope
    const zoomIsTransition = /\bzoom(s|ing)?(\s+in)?\s+(transition|transitions|between)\b|\btransitions?\b[^,]*\bzoom/.test(c)
    let motion = null
    if (/\bken[- ]?burns\b/.test(c)) motion = 'ken-burns'
    else if (/\bzoom(s|ing)? out\b|\bpull(s|ing)? back\b/.test(c) && !zoomIsTransition) motion = 'zoom-out'
    else if (/\b(zoom|zooms|zooming|push(es|ing)? in)\b/.test(c) && !zoomIsTransition) motion = 'zoom-in'
    else if (/\b(pan|pans|panning)\b/.test(c)) motion = 'pan'
    else if (/\bno (motion|movement|zoom(s|ing)?)\b|\bstatic\b|\bkeep (the )?photos? still\b/.test(c)) motion = 'none'
    if (motion) {
      set(motionScope, 'motion', motion, source, MOTION_LABELS[motion])
      if (/\b(slow|slowly|subtle|gentle|soft|elegant)\W+(?:\w+\W+)?(zoom|zooms|zooming|pan|pans|panning|motion|movement)\b/.test(c)) directives[motionScope].motionIntensity = 'low'
      if (/\b(fast|quick|dramatic|strong|big|punchy)\W+(?:\w+\W+)?(zoom|zooms|zooming|pan|pans|motion|movement)\b/.test(c)) directives[motionScope].motionIntensity = 'high'
      handled = true
    }

    // 7. Transitions
    let transition = null
    if (/\b(fade|fades|dip|dips) (through|via) black\b|\bdip(s)? to black\b/.test(c)) transition = 'fade-black'
    else if (/\b(dynamic|mixed|varied|various|different|mix of) transitions\b/.test(c)) transition = 'dynamic'
    else if (zoomIsTransition) transition = 'zoom'
    else if (/\b(circle|circles|circular|iris)\b/.test(c)) transition = 'circle'
    else if (/\b(white flash(es)?|flash(es|ing)? (to|of|through) white|flash(es)?|flash transitions?)\b/.test(c)) transition = 'flash'
    else if (/\b(wipe|wipes|wiping)\b/.test(c)) transition = 'wipe'
    else if (/\b(slide|slides|sliding|swipe|swipes)\b/.test(c)) transition = 'slide'
    else if (/\bblur(s|red|ry)?\b/.test(c)) transition = 'blur'
    else if (/\b(cross[- ]?fades?|cross[- ]?dissolves?|dissolves?)\b|\bfades between\b|\b(soft|gentle|smooth|slow)\s+fades\b|\bfades\b(?! (in|out|to|from|away))/.test(c)) transition = 'crossfade'
    else if (/\b(no transitions|hard cuts?|jump cuts?|straight cuts?|quick cuts|fast cuts|cuts|cut on|cut to the)\b/.test(c) && !/\b(hard cut|cut to black)\b/.test(c) || /\bcut on the beat\b/.test(c)) transition = 'cut'
    if (transition) {
      const tScope = scope === 'ending' && setBy.get('ending.style')?.source === source && transition === 'crossfade' ? 'ending' : scope
      set(tScope, 'transition', transition, source, TRANSITION_LABELS[transition])
      handled = true
    }
    if (/\b(fast|quick|quicker|snappy|short|rapid|faster)\s+(?:\w+\s+)?transitions?\b/.test(c)) {
      set(scope, 'transitionSpeed', 'quick', source, 'Quick transitions')
      handled = true
    } else if (/\b(slow|smooth|long|gentle|soft|elegant)\s+(?:\w+\s+)?transitions?\b/.test(c)) {
      set(scope, 'transitionSpeed', 'smooth', source, 'Smooth, longer transitions')
      handled = true
    }

    // 8. Pace (modifiers such as "slow zooms" or "slow fade" were handled above and are not pace)
    const paceText = c.replace(/\b(slow|slowly|gentle|soft|smooth|long|gradual|subtle|elegant|light|slight|fine)\W+(?:\w+\W+)?(fade|fades|fading|zoom|zooms|zooming|pan|pans|panning|crossfades?|dissolves?|motion|movement|transitions?|vignett\w*|grain\w*|tones?|colou?rs?|glow|look)\b/g, ' ')
    let pace = null
    if (/\b(speed(s|ing)? up|faster and faster|increase the (pace|tempo|speed)|pick(s|ing)? up the pace|accelerat\w*|ramp(s|ing)? up|gradually (faster|quicker)|build(s|ing)? (up )?(the )?(pace|energy|tempo|speed))\b/.test(paceText)) {
      pace = scope === 'buildUp' || scope === 'global' ? 'accelerating' : 'faster'
    } else if (/\b(slow(s|ing)? (it )?down|decelerat\w*|calm(s|ing)? down|wind(s|ing)? down)\b/.test(paceText)) pace = 'slow'
    else if (/\b(fast|faster|quick|quickly|quicker|rapid|rapidly|punchy|energetic|high[- ]energy|intense|snappy|short holds?|rapid[- ]fire|hype|explosive|frantic)\b/.test(paceText)) pace = 'fast'
    else if (/\b(slow|slowly|slower|gentle|gently|calm|calmly|relaxed|softly|soft|peaceful|leisurely|linger|lingering|long holds?|take (its|your) time|dreamy|unhurried)\b/.test(paceText)) pace = 'slow'
    else if (/\b(medium|moderate|steady|balanced|normal) (pace|speed|tempo)\b/.test(paceText)) pace = 'medium'
    else if (/\bgradually\b/.test(paceText) && scope === 'buildUp') pace = 'accelerating'
    if (pace) {
      const paceScope = pace === 'accelerating' && scope === 'global' && directives.drop.requested ? 'buildUp' : scope
      if (pace === 'accelerating' && paceScope === 'buildUp' && !directives.buildUp.requested) {
        directives.buildUp.requested = true
        say('buildUp', 'Build-up requested (pace gradually increases)', source)
      }
      set(paceScope, 'pace', pace, source, PACE_LABELS[pace])
      handled = true
    }

    // 9. Beat sync preference
    if (/\b(on|to|with) (the|every|each) beats?\b(?! drop)|\bbeat[- ]?(sync|synced|matched)\b|\bin sync with the (music|beat)\b/.test(c)) {
      directives.sync = /\b(roughly|loosely|more or less)\b/.test(c) ? 'relaxed' : 'strict'
      say('global', `Cuts follow the beat (${directives.sync === 'strict' ? 'strict' : 'relaxed'} sync)`, source)
      handled = true
    } else if (/\b(ignore|don't follow|do not follow|not on) the beat\b|\bdon't sync\b/.test(c)) {
      directives.sync = 'cinematic'
      say('global', 'Timing ignores individual beats', source)
      handled = true
    }

    // 10. Titles
    if (/\b(title|titles|text|caption|captions|heading|words?|subtitle)\b/.test(c) && /\b(add|show|put|display|with|overlay|write|include|place|title)\b/.test(c)) {
      const quoted = findQuoted(source) ?? source.match(/\b(?:saying|says|reading|reads|that says)\s+(.+)$/i)?.[1]?.trim()
      if (!quoted) {
        note('ambiguous', 'Which text should the title show? Put it in quotes, for example: add the title "Summer 2026" at the start.', source)
      } else {
        const t = findTime(c.replace(DURATION_RE, (m) => (/\b(at|from)\s*$/.test(c.slice(0, c.indexOf(m))) ? m : '')))
        const at = t != null && checkTime(t, source, 'The title') != null ? t : scope === 'ending' ? 'end' : 'start'
        if (t == null && scope !== 'ending' && scope !== 'opening') note('info', `No position given for “${quoted}”; showing it at the start.`, source)
        directives.titles.push({ text: quoted.slice(0, 120), at, source })
        say(typeof at === 'number' ? 'global' : at === 'end' ? 'ending' : 'opening', `Title “${quoted.slice(0, 120)}” ${typeof at === 'number' ? `at ${formatTimecode(at)}` : at === 'end' ? 'at the end' : 'at the start'}`, source)
      }
      handled = true
    }

    // 11. Look
    if (/\bno (letter[- ]?box(ing)?|black bars)\b/.test(c)) {
      directives.letterbox = false
      say('global', 'No letterbox', source)
      handled = true
    } else if (/\b(letter[- ]?box(ed|ing)?|black bars|cinematic bars|cinemascope|widescreen bars)\b/.test(c)) {
      directives.letterbox = true
      say('global', 'Cinematic letterbox bars', source)
      handled = true
    }
    const look = [
      [/\b(black and white|black & white|b&w|monochrome|greyscale|grayscale)\b/, { saturation: 0 }, 'Black and white'],
      [/\b(vibrant|saturated|vivid|colou?rful|punchy colou?rs?)\b/, { saturation: 1.3 }, 'More vibrant colours'],
      [/\b(muted|desaturated|washed[- ]out|faded colou?rs?|soft colou?rs?)\b/, { saturation: 0.7 }, 'Muted colours'],
      [/\b(high contrast|contrasty|more contrast)\b/, { contrast: 1.25 }, 'Higher contrast'],
      [/\b(brighter|bright and airy|light and airy|brighten)\b/, { brightness: 0.06 }, 'Brighter'],
      [/\b(darker|moody|dark and moody)\b/, { brightness: -0.06, contrast: 1.1 }, 'Darker, moodier look'],
    ]
    for (const [re, values, label] of look) {
      if (re.test(c)) {
        Object.assign(directives.adjustments, values)
        say('global', label, source)
        handled = true
      }
    }
    const looks = [
      ['noir', /\b(film noir|noir)\b/],
      ['teal-orange', /\b(teal (and|&) orange|orange (and|&) teal|blockbuster (look|grade|colou?rs?)|hollywood (look|grade|colou?rs?)|cinematic colou?r(s| grade| grading)?|colou?r grad(e|ed|ing))\b/],
      ['vintage', /\b(vintage|retro|old[- ]film|old[- ]school film|nostalgic|faded film|film look)\b/],
      ['warm', /\b(warm(er)? (tones?|colou?rs?|look|grade|light|feel)|warm and golden|golden (tones?|hour|look|glow|colou?rs?)|make it warm(er)?|warmer|sunny tones?)\b/],
      ['cool', /\b(cool(er)? (tones?|colou?rs?|look|grade|feel)|cold (tones?|look|colou?rs?|feel)|blue tones?|bluish|icy|cooler)\b/],
    ]
    const foundLook = looks.find(([, re]) => re.test(c))
    if (foundLook) {
      if (directives.effects.look && directives.effects.look !== foundLook[0]) {
        note('ambiguous', `Two colour looks were requested; using the ${LOOK_LABELS[foundLook[0]].toLowerCase()}.`, source)
      }
      directives.effects.look = foundLook[0]
      say('global', LOOK_LABELS[foundLook[0]], source)
      handled = true
    }
    const strength = (re, { low, normal, high }) => {
      const m = c.match(re)
      if (!m) return null
      const near = c.slice(Math.max(0, m.index - 24), m.index + m[0].length + 12)
      if (/\b(no|without|remove)\b/.test(near)) return 0
      if (/\b(strong|heavy|dark|deep|lots of|plenty of|intense|thick)\b/.test(near)) return high
      if (/\b(subtle|light|slight|soft|gentle|fine|a bit of|a little|faint|hint of)\b/.test(near)) return low
      return normal
    }
    const vignette = strength(/\bvignett(e|es|ed|ing)\b/, { low: 0.3, normal: 0.5, high: 0.85 })
    if (vignette != null) {
      directives.effects.vignette = vignette
      say('global', vignette === 0 ? 'No vignette' : `${vignette >= 0.8 ? 'Strong' : vignette <= 0.3 ? 'Subtle' : 'Soft'} vignette`, source)
      handled = true
    }
    const grain = strength(/\b(film grain|grain|grainy|filmic texture|film texture)\b/, { low: 0.25, normal: 0.45, high: 0.75 })
    if (grain != null) {
      directives.effects.grain = grain
      say('global', grain === 0 ? 'No film grain' : grain >= 0.7 ? 'Heavy film grain' : grain <= 0.25 ? 'Light film grain' : 'Film grain', source)
      handled = true
    }

    if (!handled) {
      if (VAGUE.test(c)) {
        note('ambiguous', `“${source}” is too general to act on. Describe the pace, transitions, motion or ending instead.`, source)
      } else {
        note('unsupported', `Not understood: “${source}”. It was not applied.`, source)
      }
    }
    lastScope = scope
  }

  // Cross-clause checks
  if (directives.drop.requested && directives.drop.at == null && directives.drop.relative == null && !dropTimeRejected) {
    note('info', 'No time given for the drop; it is placed automatically, on the biggest energy rise in the music when the track has been analysed.', 'Drop timing')
  }
  if (directives.opening.until != null && directives.drop.at != null && directives.drop.at <= directives.opening.until) {
    note('ambiguous', `The drop (${formatTimecode(directives.drop.at)}) comes before the end of the opening (${formatTimecode(directives.opening.until)}). The opening is shortened to fit.`, 'Timing')
  }

  return { version: PARSER_VERSION, directives, understood, notes, clauseCount: clauses.length }
}
