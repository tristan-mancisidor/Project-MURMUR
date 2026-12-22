import assert from 'node:assert/strict'
import { test } from 'node:test'
import { firstBrokenEntry } from '../src/audit.ts'
import { runAgent } from '../src/agents.ts'
import { checkClientWords } from '../src/checks.ts'
import { approve, check, editLetter } from '../src/lifecycle.ts'
import type { Work } from '../src/types.ts'
import { createWorld, type World } from '../src/world.ts'
import { followUp, holdMeeting } from '../workflows/meeting-followup.ts'
import { prepMeeting } from '../workflows/meeting-prep.ts'
import { onboard } from '../workflows/onboarding.ts'
import { confirmCallBack, handleRequest, runServiceSwarm } from '../workflows/service-requests.ts'
import { answerSuggestion, morningBrief, openSuggestions, watch } from '../workflows/watch.ts'

const signBoth = async (world: World, w: Work) => {
  await approve(world, w.id, w.version, 'paraplanner')
  return approve(world, w.id, w.version, 'advisor')
}
const mails = (world: World) => world.tools['outbox.list']()
const textOf = (w: Work, id: string) => w.claims.find((c) => c.id === id)?.text ?? ''

test('meeting prep: right numbers, private note kept from the client, nothing sent before both sign', async () => {
  const world = createWorld()
  const w = await prepMeeting(world, 'M-1')
  assert.equal(w.status, 'needs paraplanner')
  assert.match(textOf(w, 'acct-total'), /\$2,200,000/)
  assert.match(textOf(w, 'acct-rmd-A-12'), /\$25,000 of the \$45,000/) // 1,107,000 / 24.6 = 45,000, less 20,000
  assert.match(textOf(w, 'tax-bracket'), /22%.*\$25,000/) // 211,400 - 186,400
  assert.equal(w.rounds[0]!.length, 1)
  assert.ok(!w.letter.lines.some((l) => /fees/i.test(l.text)))
  await approve(world, w.id, 1, 'paraplanner')
  assert.equal(mails(world).length, 0)
  await approve(world, w.id, 1, 'advisor')
  assert.equal(mails(world).length, 1)
  assert.ok(world.tools['notetaker.isBooked']('M-1'))
})

test('no consent: the note taker is not on the list and cannot be booked', async () => {
  const world = createWorld()
  const w = await prepMeeting(world, 'M-3')
  assert.ok(!w.actions.some((a) => a.do === 'notetaker'))
  await signBoth(world, w)
  assert.throws(() => holdMeeting(world, 'M-3'), /not booked/)
})

test('the four readers work at the same time', async () => {
  const world = createWorld({ stepDelayMs: 20 })
  await prepMeeting(world, 'M-1')
  const readers = ['crm-scout', 'portfolio-analyst', 'plan-analyst', 'tax-analyst']
  const at = (action: string) => world.audit.entries.filter((e) => e.kind === 'agent' && e.action === action && readers.includes(e.actor)).map((e) => e.seq)
  assert.ok(Math.max(...at('start')) < Math.min(...at('done')))
})

test('sign-off order, one sign-off per role, and no stale version', async () => {
  const world = createWorld()
  const w = await prepMeeting(world, 'M-1')
  await assert.rejects(approve(world, w.id, 1, 'advisor'), /paraplanner must sign first/)
  await approve(world, w.id, 1, 'paraplanner')
  await assert.rejects(approve(world, w.id, 1, 'paraplanner'), /already signed/)
  const next = await editLetter(world, w.id, 1, 'advisor', { drop: w.letter.lines[0]!.id })
  assert.equal(next.version, 2)
  await assert.rejects(approve(world, w.id, 1, 'advisor'), /changed since/)
  await assert.rejects(approve(world, w.id, 2, 'advisor'), /paraplanner must sign first/)
})

test('every outside tool refuses unsigned work, and refuses words changed after signing', async () => {
  const world = createWorld()
  const w = await prepMeeting(world, 'M-1')
  for (const tool of ['outbox.send', 'vault.publish', 'custodian.submit', 'planning.update', 'notetaker.schedule', 'crm.openRequests'] as const)
    assert.throws(() => world.tools[tool](w), /both sign-offs/)
  world.gate.sign(w, { id: 'sam', name: 'Sam', role: 'paraplanner' })
  world.gate.sign(w, { id: 'alex', name: 'Alex', role: 'advisor' })
  const changed = structuredClone(w)
  changed.letter.lines[0]!.text = 'Something else'
  assert.throws(() => world.tools['outbox.send'](changed), /both sign-offs/)
  world.tools['outbox.send'](w)
  assert.throws(() => world.tools['outbox.send'](w), /already done/)
})

test('an agent cannot use a tool that is not in its file', async () => {
  const world = createWorld()
  await assert.rejects(runAgent(world, 'crm-scout', 'x', (ctx) => ctx.call('crm.addTask', 'HH-1001', 'x', '2026-11-20')), /may not use/)
  assert.ok(world.audit.entries.some((e) => e.kind === 'denied'))
})

test('agent files name only real tools, and only leads can change things', () => {
  const world = createWorld()
  const writes = /submit|update|schedule|publish|send|openRequests|addTask|logTouch/
  for (const def of world.agents.values()) {
    for (const t of def.tools) assert.ok(t in world.tools, `${def.name}: ${t}`)
    if (!def.name.endsWith('-lead')) assert.ok(!def.tools.some((t) => writes.test(t)), def.name)
  }
})

test('tester catches a wrong number, a number with no source, and a wrong form amount', async () => {
  const world = createWorld()
  const w = structuredClone(await prepMeeting(world, 'M-1'))
  const total = w.claims.find((c) => c.id === 'acct-total')!
  total.figures[0]!.value += 1
  total.text = 'They hold $2,200,001.'
  w.claims.find((c) => c.id === 'plan-goals')!.text = 'They want $5,000,000.'
  const messages = (await check(world, w)).map((f) => f.message).join(' ')
  assert.match(messages, /source records give \$2,200,000/)
  assert.match(messages, /\$5,000,000 has no source/)
  const r = structuredClone(await handleRequest(world, 'R-4'))
  const a = r.actions[0]!
  if (a.do === 'custodian' && a.form.type === 'distribution') a.form.amount = 15001
  assert.match((await check(world, r)).map((f) => f.message).join(' '), /form amount 15,001/)
})

test('reviewer blocks promises, dollar amounts, and account numbers in email', async () => {
  const world = createWorld()
  const w = structuredClone(await prepMeeting(world, 'M-1'))
  for (const text of ['We guarantee it', 'You have $5', 'Account 12345678', 'Write to a@example.com']) {
    w.letter.lines = [{ id: 'line-1', text, from: 'x' }]
    assert.equal(checkClientWords(w).length, 1, text)
  }
  await assert.rejects(editLetter(world, w.id, 1, 'advisor', { add: 'Returns are guaranteed' }), /Edit not saved/)
  assert.equal(world.work.get(w.id)!.version, 1)
})

test('after the meeting: plan, report, tasks and a new request, all from what was said', async () => {
  const world = createWorld()
  await signBoth(world, await prepMeeting(world, 'M-1'))
  await assert.rejects(followUp(world, 'M-1'), /not happened/)
  holdMeeting(world, 'M-1')
  const w = await followUp(world, 'M-1')
  assert.equal(w.status, 'needs paraplanner')
  assert.ok(!w.letter.lines.some((l) => /brother/.test(l.text)))
  assert.equal(world.firm.plans['HH-1001']!.annualSpending, 168000)
  await signBoth(world, w)
  assert.equal(world.firm.plans['HH-1001']!.annualSpending, 180000)
  assert.equal(world.firm.plans['HH-1001']!.portfolioValue, 2200000)
  assert.equal(world.tools['vault.list']().length, 1)
  assert.ok(world.firm.tasks.some((t) => /CPA/.test(t.title)))
  const gift = world.firm.requests.find((r) => r.ask.type === 'qcd')!
  await signBoth(world, await handleRequest(world, gift.id))
  assert.equal(world.firm.custodian['HH-1001']!.accounts.find((a) => a.id === 'A-12')!.distributedThisYear, 45000)
})

test('a number the client never said stops the follow-up', async () => {
  const world = createWorld()
  await signBoth(world, await prepMeeting(world, 'M-1'))
  holdMeeting(world, 'M-1')
  const item = world.firm.notes['M-1']!.items[0]!
  if (item.type === 'plan') item.to = 190000
  const w = await followUp(world, 'M-1')
  assert.equal(w.status, 'blocked')
  assert.match(w.rounds.at(-1)![0]!.message, /Nobody said 190,000/)
})

test('service swarm: all requests at once, and the unknown bank is stopped until a person calls', async () => {
  const world = createWorld()
  const out = await runServiceSwarm(world)
  assert.deepEqual(out, { started: 5, failed: [] })
  const odd = world.work.get('REQ-R-5')!
  assert.equal(odd.status, 'blocked')
  assert.throws(() => world.gate.sign(odd, world.firm.people[0]!), /cannot be signed/)
  assert.equal([...world.work.values()].filter((w) => w.status === 'needs paraplanner').length, 4)
  await signBoth(world, await confirmCallBack(world, 'R-5', 'paraplanner'))
  assert.equal(world.firm.custodian['HH-1001']!.accounts[0]!.cash, 152000)
})

test('one broken request does not stop the others', async () => {
  const world = createWorld()
  const ask = world.firm.requests[1]!.ask
  if (ask.type === 'beneficiary') ask.accountId = 'A-99'
  const out = await runServiceSwarm(world)
  assert.equal(out.failed.length, 1)
  assert.equal(world.work.size, 4)
})

test('compliance stops too little cash and shares that do not add up', async () => {
  const world = createWorld()
  const move = world.firm.requests[3]!.ask, ben = world.firm.requests[1]!.ask
  if (move.type === 'move') move.amount = 20001
  if (ben.type === 'beneficiary') ben.people[0]!.share = 50
  assert.match((await handleRequest(world, 'R-4')).rounds.at(-1)![0]!.message, /enough cash/)
  assert.match((await handleRequest(world, 'R-2')).rounds.at(-1)![0]!.message, /add up to 100/)
})

test('records that change after the first sign-off stop the release', async () => {
  const world = createWorld()
  const w = await handleRequest(world, 'R-3')
  await approve(world, w.id, 1, 'paraplanner')
  world.firm.custodian['HH-1004']!.accounts[0]!.distributedThisYear = 10000
  await assert.rejects(approve(world, w.id, 1, 'advisor'), /Not released/)
  assert.equal(mails(world).length, 0)
  const again = await handleRequest(world, 'R-3')
  assert.match(textOf(again, 'req-rmd'), /\$13,000/)
})

test('a release that stops part way can finish, with nothing done twice', async () => {
  const world = createWorld()
  const w = await handleRequest(world, 'R-4')
  await approve(world, w.id, 1, 'paraplanner')
  const send = world.tools['outbox.send']
  world.tools['outbox.send'] = () => { throw new Error('Mail is down') }
  await assert.rejects(approve(world, w.id, 1, 'advisor'), /Mail is down/)
  world.tools['outbox.send'] = send
  assert.equal((await approve(world, w.id, 1, 'advisor')).status, 'released')
  assert.equal(world.firm.custodian['HH-1003']!.accounts[0]!.cash, 5000)
  assert.equal(mails(world).length, 1)
})

test('onboarding opens accounts after sign-off, and a missing ID stops it', async () => {
  const world = createWorld()
  await signBoth(world, await onboard(world, 'HH-1005'))
  assert.equal(world.firm.custodian['HH-1005']!.accounts.length, 3)
  assert.equal(world.firm.households.at(-1)!.stage, 'client')
  const other = createWorld()
  other.firm.households.at(-1)!.documents[1]!.received = false
  const w = await onboard(other, 'HH-1005')
  assert.equal(w.status, 'blocked')
  assert.match(w.rounds.at(-1)![0]!.message, /Photo ID, Quinn is missing/)
})

test('watcher suggests, never repeats itself, and acts only when a person accepts', async () => {
  const world = createWorld()
  await watch(world)
  const n = world.suggestions.length
  await watch(world)
  assert.equal(world.suggestions.length, n)
  assert.equal(world.work.size, 0)
  for (const id of ['cash-V-1', 'rmd-A-12', 'birthday-robin', 'form-F-1']) assert.ok(world.suggestions.some((s) => s.id === id), id)
  assert.ok(!world.suggestions.some((s) => s.id === 'rmd-A-41')) // Dogwood already asked for this one.
  await answerSuggestion(world, 'prep-M-1', true, 'paraplanner')
  assert.ok(world.work.has('PREP-M-1'))
  await answerSuggestion(world, 'birthday-robin', false, 'paraplanner')
  await assert.rejects(answerSuggestion(world, 'birthday-robin', true, 'paraplanner'), /already answered/)
  await prepMeeting(world, 'M-2')
  assert.ok(!openSuggestions(world).some((s) => s.id === 'prep-M-2'))
  assert.equal(morningBrief(world, 'paraplanner').ready.length, 2)
})

test('the log shows an edited or missing entry', async () => {
  const world = createWorld()
  await watch(world)
  assert.equal(firstBrokenEntry(world.audit.entries), null)
  const edited = structuredClone(world.audit.entries)
  edited[2]!.detail = 'x'
  assert.equal(firstBrokenEntry(edited), 3)
  assert.equal(firstBrokenEntry(world.audit.entries.toSpliced(4, 1)), 5)
})
