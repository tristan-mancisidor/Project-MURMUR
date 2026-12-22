import type { Gate } from '../src/gate.ts'
import type { Firm, Plan, PlanChange, Work } from '../src/types.ts'
import { onceSigned } from './signed.ts'

const TRIALS = 2000

/** Small fixed-seed generator, so the same plan always gives the same answer. */
function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Toy Monte Carlo in today's dollars. Return and risk are made-up straight lines from the stock share. Not for real planning. */
export function successRate(plan: Plan): number {
  const stocks = plan.targetEquity / 100
  const mean = 0.015 + 0.035 * stocks
  const spread = 0.05 + 0.12 * stocks
  const random = seeded(7)
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
  let good = 0
  for (let t = 0; t < TRIALS; t++) {
    let money = plan.portfolioValue
    for (let age = plan.ageNow; age < plan.endAge; age++) {
      // Draw every year, broke or not, so that each trial sees the same markets in every version of a plan.
      const market = 1 + mean + spread * normal()
      const flow = age < plan.retireAge ? plan.annualSaving : plan.annualIncome - plan.annualSpending
      money = money > 0 ? (money + flow) * market : 0
    }
    if (money > 0) good++
  }
  return Math.round((good / TRIALS) * 100)
}

export const withChanges = (plan: Plan, changes: PlanChange[]): Plan =>
  ({ ...plan, ...Object.fromEntries(changes.map((c) => [c.field, c.to])) })

/** Stands in for a cash-flow planning tool, in the style of eMoney or RightCapital. */
export const planning = (firm: Firm, gate: Gate) => {
  const signed = onceSigned(gate, 'Planning tool')
  const get = (id: string) => {
    const plan = firm.plans[id]
    if (!plan) throw new Error(`No plan for ${id}`)
    return plan
  }
  return {
    'planning.getPlan': get,
    /** Runs the model on the saved plan, or on a trial copy with changes. Saves nothing. */
    'planning.run': (householdId: string, changes: PlanChange[] = []) => ({ success: successRate(withChanges(get(householdId), changes)) }),
    'planning.update': (work: Work) => {
      const plan = get(work.householdId)
      const changes = signed.take(work, 'plan').flatMap((a) => a.changes)
      if (changes.some((c) => plan[c.field] !== c.from)) throw new Error('Planning tool refused: the plan changed since this was drafted')
      firm.plans[work.householdId] = { ...withChanges(plan, changes), updated: firm.today }
      signed.finish(work)
      return { updated: firm.today }
    },
  }
}
