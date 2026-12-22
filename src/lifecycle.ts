import { runAgent, type AgentContext } from './agents.ts'
import { checkClientWords, checkForms, checkNumbers } from './checks.ts'
import type { Action, Ask, Claim, Finding, Form, Letter, LetterLine, Role, Work } from './types.ts'
import { usd } from './util.ts'
import { personFor, type World } from './world.ts'

export const DISCLOSURE = 'This note is for planning talks only. It is not tax or legal advice.'
const MAX_FIX_ROUNDS = 2

/** The writers see findings without the private flag. Holding the flag back keeps the reviewer's check independent. */
export type PlainClaim = Omit<Claim, 'internal'>
export const withoutFlags = (claims: Claim[]): PlainClaim[] => claims.map(({ internal: _, ...c }) => c)

export const letterLines = (claims: PlainClaim[]): LetterLine[] =>
  claims.filter((c) => c.client).map((c, i) => ({ id: `line-${i + 1}`, text: c.client!, from: c.id }))

export const writeLetter = (world: World, claims: Claim[], parts: Pick<Letter, 'subject' | 'intro' | 'closing'>) =>
  runAgent(world, 'letter-writer', 'Write the client email', () => ({ ...parts, lines: letterLines(withoutFlags(claims)), disclosure: DISCLOSURE }))

export async function check(world: World, work: Work): Promise<Finding[]> {
  const jobs = [
    runAgent(world, 'tester', `Check the numbers in ${work.id}`, (ctx) => checkNumbers(work, ctx)),
    runAgent(world, 'reviewer', `Check the client words in ${work.id}`, () => checkClientWords(work)),
  ]
  if (work.actions.some((a) => a.do === 'custodian'))
    jobs.push(runAgent(world, 'compliance', `Check the form in ${work.id}`, (ctx) => checkForms(work, ctx, Number(world.firm.today.slice(0, 4)))))
  const found = (await Promise.all(jobs)).flat()
  for (const f of found) world.audit.log(f.by, 'check', 'problem found', `${work.id} ${f.item}: ${f.message}`)
  if (!found.length) world.audit.log('checks', 'check', 'passed', `${work.id} version ${work.version}`)
  return found
}

/** Checks a draft, sends bad email lines back to the writer, and stops for a person when that is not enough. */
export async function checkAndFix(world: World, work: Work) {
  for (let round = 0; ; round++) {
    const found = await check(world, work)
    work.rounds.push(found)
    if (!found.length) { work.status = 'needs paraplanner'; break }
    const badLines = new Set(work.letter.lines.map((l) => l.id).filter((id) => found.some((f) => f.item === id)))
    if (round === MAX_FIX_ROUNDS || !badLines.size) { work.status = 'blocked'; break }
    work.letter.lines = await runAgent(world, 'letter-writer', `Fix ${badLines.size} line(s) in ${work.id}`, () =>
      work.letter.lines.filter((l) => !badLines.has(l.id)))
  }
  checkIn(world, 'paraplanner', work.id, work.status === 'blocked'
    ? `${work.title} is stopped. ${work.rounds.at(-1)![0]!.message}`
    : `${work.title} is ready for you to review.`)
}

/** Agents come to the person: a short message when work needs them. */
export function checkIn(world: World, role: Role, workId: string, text: string) {
  world.checkIns.push({ id: world.checkIns.length + 1, for: role, text, workId })
}

/** Runs one drafting job at a time per work id, and saves the result as the next version. */
export async function draft(world: World, id: string, make: () => Promise<Omit<Work, 'id' | 'version' | 'status' | 'rounds' | 'done'>>) {
  return exclusive(world, id, async () => {
    const old = world.work.get(id)
    if (old?.status === 'released') throw new Error('This work is already released.')
    if (old?.done.length) throw new Error('This work is partly released. Finish the release instead.')
    const work: Work = { ...(await make()), id, version: (old?.version ?? 0) + 1, status: 'blocked', rounds: [], done: [] }
    await checkAndFix(world, work)
    world.work.set(id, work)
    return work
  })
}

async function exclusive<T>(world: World, id: string, fn: () => Promise<T>): Promise<T> {
  if (world.busy.has(id)) throw new Error('The agents are working on this now.')
  world.busy.add(id)
  try { return await fn() } finally { world.busy.delete(id) }
}

export function getWork(world: World, id: string, version?: number) {
  const work = world.work.get(id)
  if (!work) throw new Error(`No work called ${id}`)
  if (version !== undefined && work.version !== version) throw new Error('This changed since you opened it. Read the new version first.')
  return work
}

/** A person changes the client email. This makes a new version, runs the checks again and voids old sign-offs. */
export async function editLetter(world: World, id: string, version: number, role: Role, edit: { drop?: string; add?: string }) {
  return exclusive(world, id, async () => {
    const old = getWork(world, id, version)
    if (old.status === 'released' || old.done.length) throw new Error('This work is already released.')
    const next = structuredClone(old)
    const person = personFor(world, role)
    if (edit.drop) next.letter.lines = next.letter.lines.filter((l) => l.id !== edit.drop)
    const add = edit.add?.trim()
    if (add) next.letter.lines.push({ id: `line-${person.id}-${next.version}`, text: add, from: `added by ${person.name}` })
    next.version++
    const found = await check(world, next)
    // A person's own words are never dropped without telling them.
    const mine = found.find((f) => f.by === 'reviewer')
    if (mine) throw new Error(`Edit not saved. ${mine.message}`)
    next.rounds.push(found)
    next.status = found.length ? 'blocked' : 'needs paraplanner'
    world.work.set(id, next)
    world.audit.log(person.name, 'human', 'edited', `${id} version ${next.version}`)
    return next
  })
}

/** Records one sign-off on the version the person read. The advisor's sign-off starts the release. */
export async function approve(world: World, id: string, version: number, role: Role) {
  return exclusive(world, id, async () => {
    const work = getWork(world, id, version)
    const person = personFor(world, role)
    // Both already signed, so an earlier release stopped part way. Finish it.
    if (work.status !== 'released' && world.gate.isOpen(work)) { await release(world, work); return work }
    world.gate.sign(work, person)
    world.audit.log(person.name, 'human', 'signed', `${id} version ${version} as ${role}`)
    if (role === 'paraplanner') {
      work.status = 'needs advisor'
      checkIn(world, 'advisor', id, `${work.title} is ready for your sign-off.`)
      return work
    }
    // Records can change between drafting and signing. Check once more before anything goes out.
    const stale = await check(world, work)
    if (stale.length) {
      work.rounds.push(stale)
      work.status = 'blocked'
      checkIn(world, 'paraplanner', id, `${work.title} is stopped. The records changed. ${stale[0]!.message}`)
      throw new Error(`Not released. ${stale[0]!.message} Ask the agents to draft it again.`)
    }
    await release(world, work)
    return work
  })
}

const LEAD = { prep: 'meeting-lead', followup: 'meeting-lead', service: 'service-lead', onboarding: 'onboarding-lead' } as const

export const ASK_NAME: Record<Ask['type'], string> = {
  address: 'address change', beneficiary: 'beneficiary update', rmd: 'required withdrawal', qcd: 'gift from IRA', move: 'money move',
}

const describeForm = (f: Form): string => {
  switch (f.type) {
    case 'address': return `Change the address to ${f.address}`
    case 'beneficiary': return `Name ${f.people.map((p) => `${p.name} ${p.share}%`).join(' and ')} as beneficiaries`
    case 'distribution': return `Send ${usd(f.amount)} to ${f.to}`
    case 'open': return `Open ${f.accounts.length} accounts at the custodian`
  }
}

export const describe = (a: Action): string => {
  switch (a.do) {
    case 'custodian': return describeForm(a.form)
    case 'plan': return `Save ${a.changes.length} plan change${a.changes.length === 1 ? '' : 's'}`
    case 'notetaker': return 'Add the AI note taker to the meeting'
    case 'vault': return 'Share the report in the client vault'
    case 'request': return `Open a client request: ${ASK_NAME[a.ask.type]}`
    case 'task': return `Add a task: ${a.title}`
    case 'email': return 'Send the client email'
  }
}

/** Carries out the signed actions in order. If one fails, the finished ones are kept and a retry skips them. */
async function release(world: World, work: Work) {
  await runAgent(world, LEAD[work.kind], `Release ${work.id}`, (ctx) => {
    const once = new Set<Action['do']>()
    for (const [i, a] of work.actions.entries()) {
      // One tool call covers every action of its type. Tasks are the exception: one call each.
      if (!work.done.includes(i) && (a.do === 'task' || !once.has(a.do))) {
        carryOut(ctx, work, a)
        world.audit.log(LEAD[work.kind], 'release', a.do, `${work.id}: ${describe(a)}`)
      }
      once.add(a.do)
      if (!work.done.includes(i)) work.done.push(i)
    }
    ctx.call('crm.logTouch', work.householdId, `${work.title}: signed and released.`)
  })
  if (work.kind === 'service') {
    const request = world.firm.requests.find((r) => r.id === work.ref)
    if (request) request.done = true
  }
  work.status = 'released'
}

function carryOut(ctx: AgentContext, work: Work, a: Action) {
  switch (a.do) {
    case 'custodian': return ctx.call('custodian.submit', work)
    case 'plan': return ctx.call('planning.update', work)
    case 'notetaker': return ctx.call('notetaker.schedule', work)
    case 'vault': return ctx.call('vault.publish', work)
    case 'request': return ctx.call('crm.openRequests', work)
    case 'task': return ctx.call('crm.addTask', work.householdId, a.title, a.due)
    case 'email': return ctx.call('outbox.send', work)
  }
}
