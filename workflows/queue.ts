import { ASK_NAME } from '../src/lifecycle.ts'
import type { Form, Role, Work } from '../src/types.ts'
import { niceTime, usd } from '../src/util.ts'
import { householdOf, type World } from '../src/world.ts'
import { openSuggestions } from './watch.ts'

/** One question for a person, small enough to answer at a glance. Use as few words as possible. */
export type Card = {
  id: string; label: string; question: string; points: string[]; button: string
  type: 'sign' | 'call' | 'redo' | 'suggestion'
  work?: { id: string; version: number; kind: Work['kind']; ref: string }
}
const MAX_POINTS = 3
/** What each kind of work shows first. Other findings wait behind "Details". */
const FIRST: Partial<Record<Work['kind'], string[]>> = {
  prep: ['acct-rmd', 'acct-V', 'acct-mix', 'crm-F', 'plan-gap'],
  followup: ['plan-annual', 'plan-retire', 'plan-result', 'plan-portfolio'],
}
const upper = (s: string) => s[0]!.toUpperCase() + s.slice(1)

export function dayAndTime(world: World, m: { date: string; time: string }) {
  const day = m.date === world.firm.today ? 'Today' : new Date(m.date + 'T00:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })
  return `${day}, ${niceTime(m.time)}`
}

/** Best findings first, private ones never. */
export function keyPoints(w: Work): string[] {
  const order = FIRST[w.kind] ?? []
  const rank = (id: string) => { const i = order.findIndex((p) => id.startsWith(p)); return i < 0 ? 99 : i }
  return w.claims.filter((c) => c.short && !c.internal).sort((a, b) => rank(a.id) - rank(b.id)).slice(0, MAX_POINTS).map((c) => c.short!)
}

/** Forms speak from the form itself, so the amount and the place it goes are always what the person signs. */
function formWords(world: World, w: Work, form: Form): Pick<Card, 'label' | 'question' | 'points' | 'button'> {
  const h = householdOf(world, w.householdId).name
  const others = keyPoints(w)
  switch (form.type) {
    case 'address': return { label: 'New address', question: `Change ${h}’s address?`, points: [form.address], button: 'Change it' }
    case 'beneficiary': return { label: 'Beneficiaries', question: `Update ${h}’s beneficiaries?`, points: form.people.map((p) => `${p.name} ${p.share}%`), button: 'Update' }
    case 'open': return { label: 'New client', question: `Open ${h}’s accounts?`, points: form.accounts.map((a) => a.name), button: 'Open' }
    case 'distribution': {
      const gift = form.reason === 'qcd'
      return {
        label: gift ? `${h}, gift from IRA` : upper(ASK_NAME[form.reason]), button: 'Send',
        question: gift ? `Give ${usd(form.amount)}?` : `Send ${h} ${usd(form.amount)}?`,
        points: [`To ${form.to}`, ...others].slice(0, MAX_POINTS),
      }
    }
  }
}

function words(world: World, w: Work): Pick<Card, 'label' | 'question' | 'points' | 'button'> {
  const h = householdOf(world, w.householdId).name
  const form = w.actions.find((a) => a.do === 'custodian')?.form
  if (form) return formWords(world, w, form)
  if (w.kind === 'prep') return { label: dayAndTime(world, world.firm.meetings.find((x) => x.id === w.ref)!), question: `Send ${h} the agenda?`, points: keyPoints(w), button: 'Send' }
  return { label: 'After the meeting', question: `Send ${h} the new plan?`, points: keyPoints(w), button: 'Send' }
}

/** Everything waiting for this person, most urgent first. */
export function queueFor(world: World, role: Role): Card[] {
  const cards: (Card & { rank: number })[] = []
  for (const w of world.work.values()) {
    const base = { id: w.id, work: { id: w.id, version: w.version, kind: w.kind, ref: w.ref } }
    const h = householdOf(world, w.householdId).name
    if (w.status === 'blocked' && role === 'paraplanner') {
      const problem = w.rounds.at(-1)?.[0]?.message ?? 'The agents could not finish this.'
      if (w.kind === 'service' && problem.includes('phone number on file')) {
        const said = words(world, w)
        cards.push({ ...base, rank: 0, type: 'call', label: 'Possible fraud', question: `Call ${h} first`, points: [said.question.replace('?', ''), ...said.points.map((p) => p.replace('To bank', 'New bank'))].slice(0, MAX_POINTS), button: 'They confirmed' })
      } else cards.push({ ...base, rank: 0, type: 'redo', label: 'Stopped', question: w.title, points: [problem], button: 'Try again' })
    }
    if (w.status === `needs ${role}`) {
      const soon = w.kind === 'prep' && world.firm.meetings.find((m) => m.id === w.ref)?.date === world.firm.today
      const said = words(world, w)
      cards.push({ ...base, ...said, rank: soon ? 1 : w.kind === 'followup' ? 2 : 3, type: 'sign', button: role === 'advisor' ? said.button : 'Looks good' })
    }
  }
  for (const s of openSuggestions(world)) {
    if (s.for !== role) continue
    // This week's meeting already covers the client's money and forms. Do not ask twice.
    if (/^(cash|rmd|form)-/.test(s.id) && world.firm.meetings.some((m) => m.householdId === s.householdId)) continue
    // A suggestion reads "Reason. What to do."
    const cut = s.text.lastIndexOf('. ', s.text.length - 2)
    cards.push({ id: s.id, rank: 4, type: 'suggestion', label: s.text.slice(0, cut), question: s.text.slice(cut + 2), points: [], button: 'Yes' })
  }
  return cards.sort((a, b) => a.rank - b.rank).map(({ rank: _, ...c }) => c)
}
