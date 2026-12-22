import { runAgent } from '../src/agents.ts'
import { from, show } from '../src/figures.ts'
import { draft, withoutFlags, writeLetter } from '../src/lifecycle.ts'
import type { Action, Claim, Figure, NoteItem, Notes, PlanChange, PlanField, Report, Source } from '../src/types.ts'
import { niceDate } from '../src/util.ts'
import type { World } from '../src/world.ts'
import { totalOf } from './meeting-prep.ts'

const LABEL: Record<PlanField, string> = {
  portfolioValue: 'Account total in the plan', annualSaving: 'Yearly savings', annualSpending: 'Yearly spending', retireAge: 'Retirement age',
}
const SHORT: Record<PlanField, string> = { portfolioValue: 'Accounts', annualSaving: 'Savings', annualSpending: 'Spending', retireAge: 'Retire at' }
const unitOf = (f: PlanField) => (f === 'retireAge' ? 'plain' : 'usd') as Figure['unit']

const readNotes = (world: World, meetingId: string) => runAgent(world, 'note-reader', 'Read the meeting notes', (ctx) => {
  const notes: Notes = ctx.call('notetaker.getNotes', meetingId)
  const claims: Claim[] = notes.items.map((item) => {
    const line = notes.lines.find((l) => l.id === item.line)
    // The quote is shown without its number: the plan finding below carries the number and its source.
    return {
      id: `note-${item.id}`, agent: 'note-reader', section: 'What changed', figures: [], client: item.client,
      text: line ? `${line.who} said: “${line.text}”` : 'No matching line in the notes.',
      internal: item.type === 'private',
      sources: [{ tool: 'notetaker.getNotes', id: meetingId, path: `lines.#${item.line}.text` }],
    }
  })
  return { items: notes.items, claims }
})

const modelPlan = (world: World, hid: string, meetingId: string, items: NoteItem[]) =>
  runAgent(world, 'plan-modeler', 'Try the plan changes', (ctx) => {
    const plan = ctx.call('planning.getPlan', hid)
    const inPlan = (field: PlanField): Source => ({ tool: 'planning.getPlan', id: hid, path: field })
    const claims: Claim[] = []
    const changes: PlanChange[] = []
    const add = (field: PlanField, to: Figure, why: Source) => {
      if (plan[field] === to.value) return
      const old = from(unitOf(field), plan[field], inPlan(field))
      changes.push({ field, from: plan[field], to: to.value })
      claims.push({ id: `plan-${field}`, agent: 'plan-modeler', section: 'Plan update', text: `${LABEL[field]}: ${show(old)} to ${show(to)}.`, short: `${SHORT[field]} ${show(old)} to ${show(to)}`, figures: [old, to], sources: [inPlan(field), why] })
    }
    const accounts = ctx.call('custodian.getAccounts', hid)
    add('portfolioValue', totalOf(hid, accounts, ['equity', 'fixed', 'cash']), { tool: 'custodian.getAccounts', id: hid, path: '0.id' })
    for (const item of items) {
      if (item.type !== 'plan') continue
      const said: Source = { tool: 'notetaker.getNotes', id: meetingId, path: `items.#${item.id}.to` }
      add(item.field, from(unitOf(item.field), item.to, said), said)
    }
    const before = from('pct', ctx.call('planning.run', hid).success, { tool: 'planning.run', id: hid, path: 'success' })
    const run: Source = { tool: 'planning.run', id: hid, path: 'success', changes }
    const after = from('pct', ctx.call('planning.run', hid, changes).success, run)
    claims.push({ id: 'plan-result', agent: 'plan-modeler', section: 'Plan update', text: `The plan worked in ${show(before)} of model runs. With these changes it works in ${show(after)}.`, short: `Success ${show(before)} to ${show(after)}`, figures: [before, after], sources: [run] })
    return { claims, changes }
  })

const writeReport = (world: World, title: string, claims: Claim[]) =>
  runAgent(world, 'report-writer', 'Write the client report', (): Report => ({
    title,
    lines: withoutFlags(claims).filter((c) => c.section === 'Plan update').map(({ text, figures }) => ({ text, figures })),
  }))

/** After the meeting: read the notes, try the plan changes, then draft the report and the email. */
export function followUp(world: World, meetingId: string) {
  return draft(world, `NOTES-${meetingId}`, () => runAgent(world, 'meeting-lead', `Follow up on ${meetingId}`, async (ctx) => {
    const m = ctx.call('crm.getMeeting', meetingId)
    if (!m.held) throw new Error('This meeting has not happened yet.')
    const h = ctx.call('crm.getHousehold', m.householdId)
    const notes = await readNotes(world, meetingId)
    const plan = await modelPlan(world, h.id, meetingId, notes.items)
    const claims = [...notes.claims, ...plan.claims]
    const [report, letter] = await Promise.all([
      writeReport(world, `${h.name} plan update, ${niceDate(m.date)}`, claims),
      writeLetter(world, claims, { subject: `Follow-up from our meeting on ${niceDate(m.date)}`, intro: 'Thank you for your time. Here is what we agreed:', closing: 'Your updated plan summary is in your client vault. Tell us if we missed something.' }),
    ])
    const actions: Action[] = [
      ...(plan.changes.length ? [{ do: 'plan' as const, changes: plan.changes }] : []),
      ...notes.items.flatMap((i): Action[] => (i.type === 'request' ? [{ do: 'request', ask: i.ask }] : i.type === 'task' ? [{ do: 'task', title: i.title, due: i.due }] : [])),
      { do: 'vault' }, { do: 'email' },
    ]
    return { kind: 'followup', ref: meetingId, householdId: h.id, title: `${h.name} follow-up`, claims, letter, report, actions }
  }))
}

/** Demo control: marks the meeting as held. The mock notes exist only if the note taker was booked. */
export function holdMeeting(world: World, meetingId: string) {
  const m = world.firm.meetings.find((x) => x.id === meetingId)
  if (!m) throw new Error(`No meeting ${meetingId}`)
  if (!world.tools['notetaker.isBooked'](meetingId)) throw new Error('The note taker is not booked for this meeting. Sign the meeting packet first.')
  m.held = true
  world.audit.log('demo', 'human', 'meeting held', meetingId)
}
