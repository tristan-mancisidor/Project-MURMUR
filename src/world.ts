import { readFileSync } from 'node:fs'
import { loadAgents } from './agents.ts'
import { Audit } from './audit.ts'
import { Gate } from './gate.ts'
import { buildTools } from './tools.ts'
import type { CheckIn, Firm, Role, Suggestion, Work } from './types.ts'

/** One running demo: fake firm, tools, agents, sign-offs and log. State lives in memory. */
export function createWorld(opts: { auditFile?: string; stepDelayMs?: number } = {}) {
  const firm: Firm = JSON.parse(readFileSync(new URL('../data/firm.json', import.meta.url), 'utf8'))
  const gate = new Gate()
  return {
    firm, gate,
    tools: buildTools(firm, gate),
    agents: loadAgents(),
    audit: new Audit(opts.auditFile),
    stepDelayMs: opts.stepDelayMs ?? 0,
    working: new Set<string>(),
    /** Ids of work the agents are drafting or releasing now. */
    busy: new Set<string>(),
    work: new Map<string, Work>(),
    checkIns: [] as CheckIn[],
    suggestions: [] as Suggestion[],
  }
}
export type World = ReturnType<typeof createWorld>

export const personFor = (world: World, role: Role) => {
  const person = world.firm.people.find((p) => p.role === role)
  if (!person) throw new Error(`Nobody has the role ${role}`)
  return person
}
export const householdOf = (world: World, id: string) => {
  const h = world.firm.households.find((x) => x.id === id)
  if (!h) throw new Error(`No household ${id}`)
  return h
}
