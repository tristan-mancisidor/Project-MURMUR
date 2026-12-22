import assert from 'node:assert/strict'
import { test } from 'node:test'
import { approve } from '../src/lifecycle.ts'
import { createWorld } from '../src/world.ts'
import { Assistant } from '../voice/assistant.ts'
import { catchUp, overnight } from '../workflows/catch-up.ts'
import { holdMeeting } from '../workflows/meeting-followup.ts'
import { queueFor } from '../workflows/queue.ts'

test('overnight: drafts are ready, nothing went out, and today’s meeting comes first', async () => {
  const world = createWorld()
  await overnight(world)
  assert.equal(world.tools['outbox.list']().length, 0)
  const cards = queueFor(world, 'advisor')
  assert.equal(cards[0]!.id, 'PREP-M-1')
  assert.ok(cards.every((c) => c.points.length <= 3))
  assert.ok(!JSON.stringify([...cards, ...queueFor(world, 'paraplanner')]).match(/fees|brother/i))
})

test('the possible fraud is the paraplanner’s first card, and the advisor cannot sign it', async () => {
  const world = createWorld()
  await overnight(world)
  assert.equal(queueFor(world, 'paraplanner')[0]!.type, 'call')
  assert.ok(!queueFor(world, 'advisor').some((c) => c.id === 'REQ-R-5'))
})

test('every money card says the amount and where it goes, and uses few words', async () => {
  const world = createWorld()
  await overnight(world)
  const cards = [...queueFor(world, 'advisor'), ...queueFor(world, 'paraplanner')]
  const dogwood = cards.find((c) => c.id === 'REQ-R-3')!
  assert.equal(dogwood.question, 'Send Dogwood $23,000?')
  assert.equal(dogwood.points[0], 'To bank ending 9004')
  const fraud = cards.find((c) => c.type === 'call')!
  assert.deepEqual(fraud.points.slice(0, 2), ['Send Alder $40,000', 'New bank ending 7788'])
  for (const c of cards) assert.ok(c.question.split(' ').length <= 6, c.question)
})

test('signed work leads to new drafts without anyone asking', async () => {
  const world = createWorld()
  await overnight(world)
  await approve(world, 'PREP-M-1', 1, 'advisor')
  holdMeeting(world, 'M-1')
  await catchUp(world)
  assert.ok(queueFor(world, 'paraplanner').some((c) => c.id === 'NOTES-M-1'))
  for (const role of ['paraplanner', 'advisor'] as const) await approve(world, 'NOTES-M-1', 1, role)
  await catchUp(world)
  assert.ok(queueFor(world, 'paraplanner').some((c) => c.points.includes('To Example Animal Shelter')))
})

test('“sign it” means the card on screen, and still needs confirm', async () => {
  const world = createWorld()
  await overnight(world)
  const a = new Assistant(world)
  assert.match((await a.hear('Sign it', 'advisor', 'PREP-M-1')).say, /confirm/)
  assert.equal(world.work.get('PREP-M-1')!.status, 'needs advisor')
  await a.hear('Confirm', 'advisor')
  assert.equal(world.work.get('PREP-M-1')!.status, 'released')
  assert.equal((await a.hear('Sign it', 'advisor')).say, 'Which client?')
})
