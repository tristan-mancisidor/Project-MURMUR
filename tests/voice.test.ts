import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createWorld } from '../src/world.ts'
import { Assistant } from '../voice/assistant.ts'
import { handleRequest } from '../workflows/service-requests.ts'

const setup = async () => {
  const world = createWorld()
  const a = new Assistant(world)
  const ask = async (t: string, role: 'paraplanner' | 'advisor' = 'paraplanner') => (await a.hear(t, role)).say
  await ask('Prepare the Alder meeting')
  return { world, ask, status: () => world.work.get('PREP-M-1')!.status }
}

test('signing takes a read-back and the word confirm', async () => {
  const { ask, status } = await setup()
  assert.match(await ask('Approve the Alder packet.'), /Send the client email.*confirm/)
  assert.equal(status(), 'needs paraplanner')
  assert.match(await ask('Confirm.'), /waits for the advisor/)
  assert.equal(status(), 'needs advisor')
})

test('no, unclear words, and old approvals never sign', async () => {
  const { ask, status } = await setup()
  await ask('Confirm')
  await ask("Don't approve the Alder packet"); await ask('Confirm')
  await ask('Approve the Alder packet'); await ask('No, wait'); await ask('Confirm')
  await ask('Approve the Alder packet'); await ask('What do I have for the Alder meeting?'); await ask('Confirm')
  await ask('Approve the Alder packet'); await ask("don't confirm")
  await ask('Approve the Alder packet'); await ask('Confirm', 'advisor')
  assert.equal(status(), 'needs paraplanner')
})

test('an edit between read-back and confirm voids the sign-off', async () => {
  const { world, ask, status } = await setup()
  await ask('Approve the Alder packet')
  const { editLetter } = await import('../src/lifecycle.ts')
  await editLetter(world, 'PREP-M-1', 1, 'advisor', { add: 'Your new address' })
  assert.match(await ask('Confirm'), /changed since/)
  assert.equal(status(), 'needs paraplanner')
})

test('the read-back says the amount and where the money goes', async () => {
  const { world, ask } = await setup()
  await handleRequest(world, 'R-4')
  assert.match(await ask('Approve the Cedar money move'), /Send \$15,000 to bank ending 9003/)
})

test('it asks when two things fit, and logs every word', async () => {
  const { world, ask } = await setup()
  await handleRequest(world, 'R-1'); await handleRequest(world, 'R-2')
  assert.match(await ask('Approve the Birch request'), /Which one/)
  assert.ok(world.audit.entries.some((e) => e.kind === 'voice' && e.detail === 'Approve the Birch request'))
  assert.match(await ask('Drop line 1 from the Alder packet'), /version 2/)
})
