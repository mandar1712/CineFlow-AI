// Custom AI Director — public entry point.
//
// A director "provider" turns a project into an editing plan. The rule-based provider
// runs everywhere (browser and server) with no API key. The optional AI provider runs
// on the server only (server/services/aiDirector.js): its answer is checked by
// interpretAiResult() and planned by the same deterministic planner, so the result passes
// the same validatePlan() check and everything downstream works with either.

import { parseInstructions } from './parse.js'
import { generatePlan } from './planner.js'

export const ruleBasedDirector = {
  id: 'rule-based',
  label: 'Rule-based director',
  requiresApiKey: false,
  /** Instant, local interpretation of the instructions (for live feedback while typing). */
  interpret: (instructions, context) => parseInstructions(instructions, context),
  /** Builds a validated plan. `options.beats` will come from music analysis (Phase 4). */
  plan: (project, options) => generatePlan(project, options),
}

export { parseInstructions } from './parse.js'
export { generatePlan, planInputsKey, PlannerError, PLANNER_VERSION } from './planner.js'
export { moveClip, setClipHold, setMotion, setTransition, regenerateSection, setVideoSettings, unlockClip, moveCut, nearestBeat, snapCutToBeat, alignCutsToBeats, planStatus, summarizePlan, EditError } from './edit.js'
export { slotsFromPlan, cutPoints, maxTransitionFor, MIN_HOLD } from './layout.js'
export { formatTimecode } from './time.js'
export { AI_OUTPUT_SCHEMA, AI_SETTINGS, interpretAiResult, interpretationFromPlan } from './aiDirectives.js'
