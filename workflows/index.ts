import type { WorkKind } from '../src/types.ts'
import type { World } from '../src/world.ts'
import { followUp } from './meeting-followup.ts'
import { prepMeeting } from './meeting-prep.ts'
import { onboard } from './onboarding.ts'
import { handleRequest } from './service-requests.ts'

const START = { prep: prepMeeting, followup: followUp, service: handleRequest, onboarding: onboard }

/** Starts any workflow, or drafts it again. `ref` is a meeting, request or household id. */
export const start = (world: World, kind: WorkKind, ref: string) => START[kind](world, ref)
