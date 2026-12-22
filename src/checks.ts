import type { AgentContext } from './agents.ts'
import { amountsIn, dig, recompute, show } from './figures.ts'
import type { Figure, Finding, Source, Work } from './types.ts'
import { ageInYear } from './util.ts'

/** A quote can appear as a source for one amount: `spoken` checks that the client really said the number. */
const digits = (n: number) => n.toLocaleString('en-US')

/** Tester: every number has a source, and the source still says so. */
export function checkNumbers(work: Work, ctx: AgentContext): Finding[] {
  const found: Finding[] = []
  const fail = (item: string, message: string) => found.push({ by: 'tester', item, message })
  const cache = new Map<string, unknown>()
  const read = (s: Source): unknown => {
    const key = JSON.stringify([s.tool, s.id, s.changes])
    if (!cache.has(key)) {
      const call = ctx.call as (tool: string, ...args: unknown[]) => unknown
      cache.set(key, s.changes ? call(s.tool, s.id, s.changes) : call(s.tool, s.id))
    }
    return dig(cache.get(key), s.path)
  }

  const checkText = (item: string, text: string, figures: Figure[]) => {
    for (const f of figures) {
      let now = NaN
      try { now = recompute(f, read) } catch { /* A missing record counts as a mismatch. */ }
      if (now !== f.value) fail(item, `The draft says ${show(f)}, but the source records give ${Number.isNaN(now) ? 'nothing' : show({ ...f, value: now })}.`)
    }
    const known = new Set(figures.map(show))
    for (const amount of amountsIn(text)) if (!known.has(amount)) fail(item, `${amount} has no source.`)
  }

  for (const c of work.claims) {
    if (!c.sources.length) fail(c.id, 'This finding names no source.')
    for (const s of c.sources) {
      let there: unknown
      try { there = read(s) } catch { there = undefined }
      if (there === undefined) fail(c.id, `The source ${s.tool} ${s.id} ${s.path} does not exist.`)
    }
    checkText(c.id, `${c.text} ${c.short ?? ''}`, c.figures)
  }
  for (const [i, line] of (work.report?.lines ?? []).entries()) checkText(`report-${i + 1}`, line.text, line.figures)

  const claimed = new Set<number>()
  const collect = (f: Figure) => { claimed.add(f.value); if ('op' in f) f.inputs.forEach(collect) }
  work.claims.flatMap((c) => c.figures).forEach(collect)
  for (const a of work.actions) {
    if (a.do === 'custodian' && a.form.type === 'distribution' && !claimed.has(a.form.amount))
      fail('form', `The form amount ${digits(a.form.amount)} does not match any checked number.`)
    if (a.do === 'plan') {
      for (const change of a.changes) {
        if (!claimed.has(change.to)) fail('plan', `The new ${change.field} does not match any checked number.`)
        if (read({ tool: 'planning.getPlan', id: work.householdId, path: change.field }) !== change.from)
          fail('plan', `The plan’s ${change.field} changed since this was drafted.`)
      }
    }
    // The client must really have said a number that the note taker wrote down.
    if (a.do === 'plan' && work.kind === 'followup') {
      const notes = ctx.call('notetaker.getNotes', work.ref)
      for (const item of notes.items) {
        if (item.type !== 'plan') continue
        const line = notes.lines.find((l) => l.id === item.line)
        if (!line?.text.includes(digits(item.to))) fail('plan', `Nobody said ${digits(item.to)} in line ${item.line} of the notes.`)
      }
    }
  }
  return found
}

const PROMISES = /\b(guarantee[ds]?|risk[- ]free|can(?:no|')t lose|will outperform|sure thing|no risk)\b/i
const CONTACT = /[\w.+-]+@[\w-]+\.\w+|\b\d{3}-\d{2}-\d{4}\b|\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/
const ACCOUNT = /\b\d{6,}\b/

/** Reviewer: rules for anything a client will read. */
export function checkClientWords(work: Work): Finding[] {
  const found: Finding[] = []
  const fail = (item: string, message: string) => found.push({ by: 'reviewer', item, message })
  const internal = new Set(work.claims.filter((c) => c.internal).map((c) => c.id))
  const common = (item: string, text: string) => {
    if (PROMISES.test(text)) fail(item, 'This makes a promise about results.')
    if (CONTACT.test(text)) fail(item, 'This shows private contact or ID details.')
    if (ACCOUNT.test(text)) fail(item, 'This looks like an account number.')
  }
  for (const line of work.letter.lines) {
    if (internal.has(line.from)) fail(line.id, 'This comes from a private note.')
    if (amountsIn(line.text).length || /\d{1,3},\d{3}/.test(line.text)) fail(line.id, 'Email must not show money or percent amounts.')
    common(line.id, line.text)
  }
  for (const [i, line] of (work.report?.lines ?? []).entries()) common(`report-${i + 1}`, line.text)
  if (!work.letter.lines.length) fail('letter', 'The email has nothing in it.')
  if (!work.letter.disclosure) fail('letter', 'The disclosure is missing.')
  return found
}

/** Compliance: rules for custodian forms. */
export function checkForms(work: Work, ctx: AgentContext, year: number): Finding[] {
  const found: Finding[] = []
  const fail = (message: string) => found.push({ by: 'compliance', item: 'form', message })
  const household = ctx.call('crm.getHousehold', work.householdId)
  const accounts = ctx.call('custodian.getAccounts', work.householdId)
  const request = work.kind === 'service' ? ctx.call('crm.getRequest', work.ref) : undefined

  for (const a of work.actions) {
    if (a.do !== 'custodian') continue
    const form = a.form
    if ('accountId' in form && !accounts.some((x) => x.id === form.accountId)) { fail('The account does not belong to this client.'); continue }
    if (form.type === 'address' && request?.channel === 'email' && !request.calledBack)
      fail('A new address came by email. Call the client on the phone number on file first.')
    if (form.type === 'beneficiary') {
      if (form.people.reduce((t, p) => t + p.share, 0) !== 100 || form.people.some((p) => p.share <= 0)) fail('The shares do not add up to 100.')
    }
    if (form.type === 'distribution') {
      const from = accounts.find((x) => x.id === form.accountId)!
      if (!(form.amount > 0)) fail('The amount must be more than zero.')
      if (form.amount > from.cash) fail('The account does not have enough cash.')
      if (form.reason === 'qcd') {
        const owner = household.members.find((m) => m.id === from.owner)
        // The rule is age 70½ on the gift date. 71 this year is a stricter test that needs no birthday math.
        if (from.type !== 'ira' || !owner || ageInYear(owner.born, year) < 71) fail('A gift from an IRA needs an IRA owner over age 70½.')
      }
      const ask = request?.ask
      if (ask && 'bankLast4' in ask && ask.bankLast4 !== household.bankLast4 && !request.calledBack)
        fail(`The bank ending ${ask.bankLast4} is not on file. This is a common fraud sign. Call the client on the phone number on file first.`)
    }
    if (form.type === 'open') {
      if (household.stage !== 'prospect') fail('This client already has accounts.')
      for (const d of household.documents) if (d.required && !d.received) fail(`${d.name} is missing.`)
      if (!form.accounts.length) fail('No accounts to open.')
    }
  }
  return found
}
