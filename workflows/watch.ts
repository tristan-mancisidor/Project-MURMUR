import { runAgent } from '../src/agents.ts'
import { show } from '../src/figures.ts'
import { ASK_NAME } from '../src/lifecycle.ts'
import { rmdFor } from '../src/rmd.ts'
import type { Role, Suggestion } from '../src/types.ts'
import { addDays, daysBetween, niceDate, niceTime } from '../src/util.ts'
import { householdOf, personFor, type World } from '../src/world.ts'
import { start } from './index.ts'
import { BIG_MOVE } from './meeting-prep.ts'

const RMD_WARN_DAYS = 60
const BIRTHDAY_DAYS = 7
const RECENT_DAYS = 14

/** Looks at every client and adds new suggestions. Running it twice adds nothing twice. */
export function watch(world: World) {
  return runAgent(world, 'watcher', 'Look for things that need a person', (ctx) => {
    const today = world.firm.today
    const year = Number(today.slice(0, 4))
    const suggest = (id: string, householdId: string, text: string, action: Suggestion['action'], role: Role = 'paraplanner') => {
      if (!world.suggestions.some((s) => s.id === id)) world.suggestions.push({ id, householdId, text, action, for: role, status: 'open' })
    }
    const task = (title: string, days: number) => ({ type: 'task' as const, title, due: addDays(today, days) })

    for (const m of ctx.call('crm.listMeetings')) {
      const h = householdOf(world, m.householdId)
      if (!m.held && !world.work.has(`PREP-${m.id}`)) suggest(`prep-${m.id}`, h.id, `Prepare the ${h.name} meeting (${niceDate(m.date)}, ${niceTime(m.time)}).`, { type: 'start', kind: 'prep', ref: m.id })
      if (m.held && !world.work.has(`NOTES-${m.id}`)) suggest(`followup-${m.id}`, h.id, `Draft the follow-up for the ${h.name} meeting.`, { type: 'start', kind: 'followup', ref: m.id })
    }
    const requests = ctx.call('crm.listRequests')
    for (const r of requests) if (!world.work.has(`REQ-${r.id}`)) {
      const h = householdOf(world, r.householdId)
      suggest(`request-${r.id}`, h.id, `${h.name} asked for this on ${niceDate(r.received)}: ${ASK_NAME[r.ask.type]}. Start it.`, { type: 'start', kind: 'service', ref: r.id })
    }
    const rules = ctx.call('tax.getRules', '2026')
    for (const id of ctx.call('crm.listHouseholds')) {
      const h = ctx.call('crm.getHousehold', id)
      if (h.stage === 'prospect') {
        if (!world.work.has(`NEW-${id}`)) suggest(`new-${id}`, id, `${h.name} wants to become a client. Start the account forms.`, { type: 'start', kind: 'onboarding', ref: id })
        continue
      }
      for (const m of ctx.call('custodian.getMovements', id))
        if (m.amount >= BIG_MOVE && daysBetween(m.date, today) <= RECENT_DAYS)
          suggest(`cash-${m.id}`, id, `${h.name} has a big cash move: $${m.amount.toLocaleString('en-US')} on ${niceDate(m.date)}. Plan a call about it.`, task(`Call ${h.name} about the new cash`, 2), 'advisor')
      for (const a of ctx.call('custodian.getAccounts', id)) {
        const rmd = rmdFor(h, a, rules, year)
        const waiting = requests.some((r) => (r.ask.type === 'rmd' || r.ask.type === 'qcd') && r.ask.accountId === a.id)
        if (rmd && rmd.left.value > 0 && !waiting && daysBetween(today, `${year}-12-31`) <= RMD_WARN_DAYS)
          suggest(`rmd-${a.id}`, id, `${a.name} still has ${show(rmd.left)} of required withdrawal to take by Dec 31.`, task(`Ask ${h.name} how to take the rest of the required withdrawal`, 3))
      }
      for (const f of h.forms) if (f.status === 'missing')
        suggest(`form-${f.id}`, id, `${h.name}: ${f.name} is missing. Send a new one.`, task(`Send ${h.name} a ${f.name.toLowerCase()}`, 3))
      for (const p of h.members) {
        const birthday = `${year}${p.born.slice(4)}`
        const days = daysBetween(today, birthday)
        if (days >= 0 && days <= BIRTHDAY_DAYS) suggest(`birthday-${p.id}`, id, `${p.first}’s birthday is ${niceDate(birthday)}. Send a card?`, task(`Send ${p.first} a birthday card`, Math.max(days - 2, 0)), 'advisor')
      }
    }
  })
}

const PREFIX = { prep: 'PREP', followup: 'NOTES', service: 'REQ', onboarding: 'NEW' }

/** Leaves out a suggestion to start work that someone already started. */
export const openSuggestions = (world: World) => world.suggestions.filter((s) =>
  s.status === 'open' && !(s.action.type === 'start' && world.work.has(`${PREFIX[s.action.kind]}-${s.action.ref}`)))

export type Brief = { hello: string; meetings: string[]; ready: { id: string; text: string }[]; stopped: { id: string; text: string }[]; late: string[]; suggestions: Suggestion[] }

export function morningBrief(world: World, role: Role): Brief {
  const today = world.firm.today
  const mine = role === 'paraplanner' ? 'needs paraplanner' : 'needs advisor'
  const work = [...world.work.values()]
  return {
    hello: `Good morning, ${personFor(world, role).name.split(' ')[0]}.`,
    meetings: world.firm.meetings.filter((m) => !m.held && daysBetween(today, m.date) <= 2)
      .map((m) => `${m.date === today ? 'Today' : niceDate(m.date)}, ${niceTime(m.time)}: ${householdOf(world, m.householdId).name}, ${m.kind.toLowerCase()}`),
    ready: work.filter((w) => w.status === mine).map((w) => ({ id: w.id, text: w.title })),
    stopped: work.filter((w) => w.status === 'blocked').map((w) => ({ id: w.id, text: `${w.title}: ${w.rounds.at(-1)?.[0]?.message ?? 'needs a person'}` })),
    late: world.firm.tasks.filter((t) => !t.done && t.due < today).map((t) => `${householdOf(world, t.householdId).name}: ${t.title} (due ${niceDate(t.due)})`),
    suggestions: openSuggestions(world),
  }
}

/** One tap: accept does the thing, dismiss hides it. Only a person calls this. */
export async function answerSuggestion(world: World, id: string, accept: boolean, role: Role) {
  const s = world.suggestions.find((x) => x.id === id)
  if (!s || s.status !== 'open') throw new Error('That suggestion is already answered.')
  s.status = accept ? 'accepted' : 'dismissed'
  world.audit.log(personFor(world, role).name, 'human', s.status, s.text)
  if (!accept) return
  const a = s.action
  if (a.type === 'task') { world.tools['crm.addTask'](s.householdId, a.title, a.due); return }
  await start(world, a.kind, a.ref)
}
