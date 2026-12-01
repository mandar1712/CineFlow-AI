import { parseInstructions } from '../../../shared/director/index.js'
import { resolveDuration } from '../../../shared/output.js'

/** The part of the track the video uses: from the instructions' music start, clamped to fit. */
export function usedWindow(project, trackDuration) {
  const duration = resolveDuration(project.output)
  const requested = parseInstructions(project.director.instructions, { duration }).directives.audio.startOffset ?? 0
  const start = Math.max(0, Math.min(requested, trackDuration - duration))
  return { start, end: Math.min(trackDuration, start + duration) }
}
