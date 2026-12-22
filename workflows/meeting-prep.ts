import { runAgent } from '../src/agents.ts'
import { derive, from, show } from '../src/figures.ts'
import { draft, writeLetter } from '../src/lifecycle.ts'
import { rmdFor } from '../src/rmd.ts'
import type { Account, Action, Claim, Figure, Source } from '../src/types.ts'
import { addDays, daysBetween, niceDate, niceTime } from '../src/util.ts'
import type { World } from '../src/world.ts'

/** A deposit this large needs a talk. */
export const BIG_MOVE = 50_000
const DRIFT_LIMIT = 5
const PLAN_STALE_DAYS = 180
const PLAN_GAP_LIMIT = 5

const src = (tool: string, id: string, path: string): Source => ({ tool, id, path })

/** Total held in one asset class, or in all of them, across every account. */
export function totalOf(householdId: string, accounts: Account[], kinds: ('equity' | 'fixed' | 'cash')[]): Figure {
  return derive('usd', 'sum', accounts.flatMap((a) => kinds.map((k) => from('usd', a[k], src('custodian.getAccounts', householdId, `#${a.id}.${k}`)))))
}

const scoutCrm = (world: World, hid: string) => runAgent(world, 'crm-scout', 'Read the CRM', (ctx): Claim[] => {
  const h = ctx.call('crm.getHousehold', hid)
  const claims: Claim[] = []
  const add = (c: Omit<Claim, 'agent' | 'figures'>) => claims.push({ agent: 'crm-scout', figures: [], ...c })
  for (const t of h.touches.slice(-2).reverse())
    add({ id: `crm-${t.id}`, section: 'What changed', text: `${niceDate(t.date)} ${t.kind}: ${t.summary}`, sources: [src('crm.getHousehold', hid, `touches.#${t.id}.summary`)] })
  for (const f of h.forms.filter((x) => x.status === 'missing'))
    add({ id: `crm-${f.id}`, section: 'Fix first', text: `${f.name} is missing.`, short: `Ask for the missing ${f.name.toLowerCase()}`, client: `${f.name}: please bring or sign`, sources: [src('crm.getHousehold', hid, `forms.#${f.id}.status`)] })
  if (!h.recordingConsent)
    add({ id: 'crm-consent', section: 'Fix first', text: 'No consent to record. The AI note taker will stay out of this meeting.', sources: [src('crm.getHousehold', hid, 'recordingConsent')] })
  for (const t of ctx.call('crm.getTasks', hid))
    add({ id: `crm-${t.id}`, section: 'Talk about', text: t.title, client: t.title, internal: t.internal, sources: [src('crm.getTasks', hid, `#${t.id}.title`)] })
  return claims
})

const readAccounts = (world: World, hid: string) => runAgent(world, 'portfolio-analyst', 'Read the accounts', (ctx): Claim[] => {
  const accounts = ctx.call('custodian.getAccounts', hid)
  const plan = ctx.call('planning.getPlan', hid)
  const h = ctx.call('crm.getHousehold', hid)
  const rules = ctx.call('tax.getRules', '2026')
  const claims: Claim[] = []
  const add = (c: Omit<Claim, 'agent'>) => claims.push({ agent: 'portfolio-analyst', ...c })
  const own = src('custodian.getAccounts', hid, '0.id')

  const total = totalOf(hid, accounts, ['equity', 'fixed', 'cash'])
  add({ id: 'acct-total', section: 'Snapshot', text: `They hold ${show(total)} in ${accounts.length} accounts.`, figures: [total], sources: [own] })

  const stocks = derive('pct', 'percent', [totalOf(hid, accounts, ['equity']), total])
  const target = from('pct', plan.targetEquity, src('planning.getPlan', hid, 'targetEquity'))
  const off = Math.abs(stocks.value - target.value) >= DRIFT_LIMIT
  add({
    id: 'acct-mix', section: off ? 'Talk about' : 'Snapshot', ...(off && { short: `Stocks are ${show(stocks)}. The target is ${show(target)}` }),
    text: `Stocks are ${show(stocks)} of the mix. The target is ${show(target)}.${off ? ' That is past the drift limit.' : ''}`,
    figures: [stocks, target], sources: [own, src('planning.getPlan', hid, 'targetEquity')],
    ...(off && { client: 'How your investment mix compares to your target' }),
  })

  for (const m of ctx.call('custodian.getMovements', hid).filter((x) => x.amount >= BIG_MOVE)) {
    const amount = from('usd', m.amount, src('custodian.getMovements', hid, `#${m.id}.amount`))
    add({ id: `acct-${m.id}`, section: 'What changed', text: `${niceDate(m.date)}: ${show(amount)} in. ${m.memo}.`, short: `Talk about the ${show(amount)} that came in on ${niceDate(m.date)}`, figures: [amount], sources: [src('custodian.getMovements', hid, `#${m.id}.memo`)], client: 'What to do with your new cash' })
  }

  for (const a of accounts) {
    const rmd = rmdFor(h, a, rules, Number(world.firm.today.slice(0, 4)))
    if (!rmd || rmd.left.value <= 0) continue
    add({
      id: `acct-rmd-${a.id}`, section: 'Talk about',
      text: `${a.name}: ${show(rmd.left)} of the ${show(rmd.required)} required withdrawal is left. It is due by Dec 31.${h.charitable ? ' They like to give. Ask if some of it should go straight to a charity.' : ''}`,
      short: `${show(rmd.left)} must still come out of ${a.name} by Dec 31`,
      figures: [rmd.left, rmd.required], sources: [src('custodian.getAccounts', hid, `#${a.id}.priorYearEnd`), src('tax.getRules', '2026', `uniformLifetime.${rmd.age}`)],
      client: h.charitable ? 'Your required IRA withdrawal for this year, and whether to give some of it' : 'Your required IRA withdrawal for this year',
    })
  }
  return claims
})

const readPlan = (world: World, hid: string) => runAgent(world, 'plan-analyst', 'Read the plan', (ctx): Claim[] => {
  const plan = ctx.call('planning.getPlan', hid)
  const claims: Claim[] = []
  const add = (c: Omit<Claim, 'agent'>) => claims.push({ agent: 'plan-analyst', ...c })
  const success = from('pct', ctx.call('planning.run', hid).success, src('planning.run', hid, 'success'))
  add({ id: 'plan-success', section: 'Snapshot', text: `The saved plan works in ${show(success)} of model runs.`, figures: [success], sources: [src('planning.run', hid, 'success')] })
  add({ id: 'plan-goals', section: 'Snapshot', text: `Goals: ${plan.goals.join('. ')}.`, figures: [], sources: [src('planning.getPlan', hid, 'goals.0')], client: 'Your goals, and what has changed' })
  const saved = from('usd', plan.portfolioValue, src('planning.getPlan', hid, 'portfolioValue'))
  const real = totalOf(hid, ctx.call('custodian.getAccounts', hid), ['equity', 'fixed', 'cash'])
  if (Math.abs(real.value - saved.value) / real.value * 100 >= PLAN_GAP_LIMIT)
    add({ id: 'plan-gap', section: 'Fix first', text: `The plan uses ${show(saved)}. The accounts hold ${show(real)}. Update the plan.`, short: 'The plan has old account values', figures: [saved, real], sources: [src('planning.getPlan', hid, 'portfolioValue')] })
  if (daysBetween(plan.updated, world.firm.today) > PLAN_STALE_DAYS)
    add({ id: 'plan-old', section: 'Fix first', text: `The plan was last updated ${niceDate(plan.updated)}.`, figures: [], sources: [src('planning.getPlan', hid, 'updated')] })
  return claims
})

const readTax = (world: World, hid: string) => runAgent(world, 'tax-analyst', 'Read the tax projection', (ctx): Claim[] => {
  const h = ctx.call('crm.getHousehold', hid)
  const p = ctx.call('tax.getProjection', hid)
  const brackets = ctx.call('tax.getRules', '2026').brackets[h.filing]
  const claims: Claim[] = []
  const add = (c: Omit<Claim, 'agent'>) => claims.push({ agent: 'tax-analyst', ...c })
  const i = brackets.findLastIndex(([, start]) => p.ordinaryTaxableIncome > start)
  const at = Math.max(i, 0)
  const rate = from('pct', brackets[at]![0], src('tax.getRules', '2026', `brackets.${h.filing}.${at}.0`))
  const next = brackets[at + 1]
  const figures: Figure[] = [rate]
  let text = `Their top federal rate is ${show(rate)}.`
  if (next) {
    const room = derive('usd', 'subtract', [from('usd', next[1], src('tax.getRules', '2026', `brackets.${h.filing}.${at + 1}.1`)), from('usd', p.ordinaryTaxableIncome, src('tax.getProjection', hid, 'ordinaryTaxableIncome'))])
    figures.push(room)
    text += ` They have ${show(room)} of room before the next one.`
  }
  add({ id: 'tax-bracket', section: 'Snapshot', text, figures, sources: [src('tax.getProjection', hid, 'ordinaryTaxableIncome')] })
  for (const m of ctx.call('custodian.getMovements', hid).filter((x) => x.amount >= BIG_MOVE && x.date > p.asOf))
    add({ id: `tax-${m.id}`, section: 'Fix first', text: `The tax projection is from ${niceDate(p.asOf)}. It is older than this: “${m.memo}”. Ask the CPA if tax is due.`, figures: [], sources: [src('tax.getProjection', hid, 'asOf'), src('custodian.getMovements', hid, `#${m.id}.date`)] })
  return claims
})

/** Before the meeting: four readers at once, one writer, then the checks. */
export function prepMeeting(world: World, meetingId: string) {
  return draft(world, `PREP-${meetingId}`, () => runAgent(world, 'meeting-lead', `Prepare ${meetingId}`, async (ctx) => {
    const m = ctx.call('crm.getMeeting', meetingId)
    if (m.held) throw new Error('This meeting is over.')
    const h = ctx.call('crm.getHousehold', m.householdId)
    const claims = (await Promise.all([scoutCrm, readAccounts, readPlan, readTax].map((read) => read(world, h.id)))).flat()
    const letter = await writeLetter(world, claims, {
      subject: `Agenda for our meeting on ${niceDate(m.date)} at ${niceTime(m.time)}`,
      intro: 'Here is what we plan to cover:', closing: 'What would you like to add?',
    })
    const actions: Action[] = [
      ...(h.recordingConsent ? [{ do: 'notetaker' as const, meetingId }] : []),
      { do: 'task', title: `Finish the follow-up for ${h.name}`, due: addDays(m.date, 1) },
      { do: 'email' },
    ]
    return { kind: 'prep', ref: meetingId, householdId: h.id, title: `${h.name} meeting packet`, claims, letter, actions }
  }))
}
