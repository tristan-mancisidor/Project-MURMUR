import { ASK_NAME, describe } from '../src/lifecycle.ts'
import type { Role, Work } from '../src/types.ts'
import { niceDate, niceTime } from '../src/util.ts'
import { householdOf, personFor, type World } from '../src/world.ts'
import { openSuggestions } from './watch.ts'

/** One question for a person, small enough to answer at a glance. */
export type Card = {
  id: string; client: string; question: string; points: string[]; note?: string
  type: 'sign' | 'call' | 'redo' | 'suggestion'
  work?: { id: string; version: number; kind: Work['kind']; ref: string }
}
const MAX_POINTS = 3
/** What each kind of work shows first. Other findings wait behind "See details". */
const FIRST: Record<Work['kind'], string[]> = {
  prep: ['acct-rmd', 'acct-V', 'acct-mix', 'crm-F', 'plan-gap'],
  followup: ['plan-annual', 'plan-retire', 'plan-result', 'plan-portfolio'],
  service: ['req'], onboarding: ['doc', 'form', 'open'],
}

function question(world: World, w: Work): string {
  const h = householdOf(world, w.householdId).name
  if (w.kind === 'prep') {
    const m = world.firm.meetings.find((x) => x.id === w.ref)!
    return `Send the agenda for ${m.date === world.firm.today ? 'today' : niceDate(m.date)} at ${niceTime(m.time)}?`
  }
  if (w.kind === 'followup') return `Share the new plan with ${h}, and send the follow-up?`
  const action = w.actions[0]!
  if (action.do === 'custodian' && action.form.type === 'address') return 'Change their address?'
  return `${describe(action)}?`
}

function points(w: Work): string[] {
  const rank = (id: string) => { const i = FIRST[w.kind].findIndex((p) => id.startsWith(p)); return i < 0 ? 99 : i }
  return w.claims.filter((c) => c.short && !c.internal).sort((a, b) => rank(a.id) - rank(b.id)).slice(0, MAX_POINTS).map((c) => c.short!)
}

/** Everything waiting for this person, most urgent first. */
export function queueFor(world: World, role: Role): Card[] {
  const cards: (Card & { rank: number })[] = []
  for (const w of world.work.values()) {
    const base = { id: w.id, client: householdOf(world, w.householdId).name, work: { id: w.id, version: w.version, kind: w.kind, ref: w.ref } }
    if (w.status === 'blocked' && role === 'paraplanner') {
      const problem = w.rounds.at(-1)?.[0]?.message ?? 'The agents could not finish this.'
      const call = w.kind === 'service' && problem.includes('phone number on file')
      const ask = world.firm.requests.find((r) => r.id === w.ref)?.ask
      cards.push({ ...base, rank: 0, type: call ? 'call' : 'redo', question: call ? `Call ${base.client} first. Did they ask for this ${ask ? ASK_NAME[ask.type] : 'change'}?` : `${w.title} is stopped. Try again?`, points: call ? [describe(w.actions[0]!), problem.split('. ')[0]!, ...points(w)].slice(0, MAX_POINTS) : [problem] })
    }
    if (w.status === `needs ${role}`) {
      const soon = w.kind === 'prep' && world.firm.meetings.find((m) => m.id === w.ref)?.date === world.firm.today
      cards.push({ ...base, rank: soon ? 1 : w.kind === 'followup' ? 2 : 3, type: 'sign', question: question(world, w), points: points(w), ...(role === 'advisor' && { note: `${personFor(world, 'paraplanner').name} checked this.` }) })
    }
  }
  for (const s of openSuggestions(world)) {
    if (s.for !== role) continue
    // This week's meeting already covers the client's money and forms. Do not ask twice.
    if (/^(cash|rmd|form)-/.test(s.id) && world.firm.meetings.some((m) => m.householdId === s.householdId)) continue
    cards.push({ id: s.id, client: householdOf(world, s.householdId).name, rank: 4, type: 'suggestion', question: s.text, points: [] })
  }
  return cards.sort((a, b) => a.rank - b.rank).map(({ rank: _, ...c }) => c)
}
