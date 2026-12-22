/** Runs the whole firm day in the terminal: brief, prep, meeting, follow-up, service swarm and a new client. */
import { firstBrokenEntry } from '../src/audit.ts'
import { approve, describe } from '../src/lifecycle.ts'
import type { Work } from '../src/types.ts'
import { createWorld } from '../src/world.ts'
import { Assistant } from '../voice/assistant.ts'
import { followUp, holdMeeting } from '../workflows/meeting-followup.ts'
import { prepMeeting } from '../workflows/meeting-prep.ts'
import { onboard } from '../workflows/onboarding.ts'
import { confirmCallBack, runServiceSwarm } from '../workflows/service-requests.ts'
import { morningBrief, watch } from '../workflows/watch.ts'

const world = createWorld()
const assistant = new Assistant(world)
const title = (t: string) => console.log(`\n\x1b[1m${t}\x1b[0m`)
const show = (work: Work) => {
  title(`${work.title}: ${work.status}`)
  for (const section of new Set(work.claims.map((c) => c.section))) {
    console.log(`  ${section}`)
    for (const c of work.claims.filter((x) => x.section === section)) console.log(`    - ${c.text}${c.internal ? ' [private]' : ''}  (${c.agent})`)
  }
  work.rounds.flat().forEach((f) => console.log(`  Caught by ${f.by}: ${f.message}`))
}
const signBoth = async (work: Work) => {
  await approve(world, work.id, work.version, 'paraplanner')
  await approve(world, work.id, work.version, 'advisor')
  console.log(`  Both people signed. Done: ${work.actions.map(describe).join('; ')}.`)
}
const talk = async (text: string, role: 'paraplanner' | 'advisor') => console.log(`  ${role}: “${text}”\n  assistant: “${(await assistant.hear(text, role)).say}”`)

title(world.firm.firm)
await watch(world)
const brief = morningBrief(world, 'advisor')
console.log(`  ${brief.hello}`)
brief.meetings.forEach((m) => console.log(`  Meeting: ${m}`))
brief.late.forEach((m) => console.log(`  Late: ${m}`))
brief.suggestions.forEach((s, i) => console.log(`  ${i + 1}. ${s.text}`))

show(await prepMeeting(world, 'M-1'))
title('Signing by voice')
await talk('What do I have for the Alder meeting?', 'paraplanner')
await talk('Approve the Alder packet', 'paraplanner')
await talk('Confirm', 'paraplanner')
await talk('Approve the Alder packet', 'advisor')
await talk('Confirm', 'advisor')

holdMeeting(world, 'M-1')
const after = await followUp(world, 'M-1')
show(after)
await signBoth(after)

title('Service swarm: every open request at once')
const { started, failed } = await runServiceSwarm(world)
console.log(`  ${started} clerks worked at the same time.`)
failed.forEach((f) => console.log(`  Failed: ${f}`))
for (const work of [...world.work.values()].filter((w) => w.kind === 'service')) {
  show(work)
  if (work.status !== 'blocked') await signBoth(work)
}
title('A person calls the client about the new bank')
const again = await confirmCallBack(world, 'R-5', 'paraplanner')
console.log(`  ${again.title}: ${again.status}`)
await signBoth(again)

const elm = await onboard(world, 'HH-1005')
show(elm)
await signBoth(elm)

title('End of day')
console.log(`  ${world.tools['outbox.list']().length} emails in the mock outbox. ${world.tools['vault.list']().length} report in the mock vault.`)
console.log(`  ${world.audit.entries.length} log entries. Log check: ${firstBrokenEntry(world.audit.entries) === null ? 'whole' : 'BROKEN'}.`)
const left = [...world.work.values()].filter((w) => w.status !== 'released')
if (left.length) { console.log(`  Not released: ${left.map((w) => w.id).join(', ')}`); process.exitCode = 1 }
