import { crm } from '../mocks/crm.ts'
import { custodian } from '../mocks/custodian.ts'
import { notetaker } from '../mocks/notetaker.ts'
import { outbox } from '../mocks/outbox.ts'
import { planning } from '../mocks/planning.ts'
import { tax } from '../mocks/tax.ts'
import { vault } from '../mocks/vault.ts'
import type { Gate } from './gate.ts'
import type { Firm } from './types.ts'

/** Every tool an agent can be given. Swap a mock for a real connector here. */
export const buildTools = (firm: Firm, gate: Gate) => ({
  ...crm(firm, gate), ...custodian(firm, gate), ...planning(firm, gate), ...tax(firm),
  ...notetaker(firm, gate), ...vault(gate), ...outbox(firm, gate),
})
export type Tools = ReturnType<typeof buildTools>
