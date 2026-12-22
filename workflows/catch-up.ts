import { approve } from '../src/lifecycle.ts'
import type { World } from '../src/world.ts'
import { start } from './index.ts'
import { openSuggestions, watch } from './watch.ts'

/**
 * Drafts everything that can be drafted now, all at once, without being asked. Drafting changes nothing outside,
 * and every draft still needs both sign-offs. A job that fails stays in the list as a suggestion for a person.
 */
export async function catchUp(world: World) {
  await watch(world)
  await Promise.allSettled(openSuggestions(world).map((s) => (s.action.type === 'start' ? start(world, s.action.kind, s.action.ref) : undefined)))
}

/** Sets the demo to 8 AM: the agents worked overnight, and the paraplanner already signed a few things. */
export async function overnight(world: World) {
  await catchUp(world)
  world.audit.log('demo', 'human', 'early sign-offs', 'Sam signed three items before the demo starts')
  for (const id of ['PREP-M-1', 'REQ-R-3', 'REQ-R-1']) await approve(world, id, 1, 'paraplanner')
}
