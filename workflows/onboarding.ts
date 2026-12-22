import { runAgent } from '../src/agents.ts'
import { draft, writeLetter } from '../src/lifecycle.ts'
import type { Action, Claim, Source } from '../src/types.ts'
import { addDays } from '../src/util.ts'
import type { World } from '../src/world.ts'

const gatherPaperwork = (world: World, hid: string) => runAgent(world, 'paperwork-clerk', 'Gather paperwork and fill forms', (ctx) => {
  const h = ctx.call('crm.getHousehold', hid)
  const accounts = h.accountsWanted ?? []
  const at = (path: string): Source => ({ tool: 'crm.getHousehold', id: hid, path })
  const claim = (id: string, section: Claim['section'], text: string, source: Source, client?: string, short?: string): Claim =>
    ({ id, agent: 'paperwork-clerk', section, text, figures: [], sources: [source], ...(client && { client }), ...(short && { short }) })
  const claims = [
    ...h.documents.map((d) => claim(`doc-${d.id}`, d.received ? 'Snapshot' : 'Fix first',
      `${d.name}: ${d.received ? 'here' : d.required ? 'missing, and we need it' : 'missing, but it can wait'}.`, at(`documents.#${d.id}.received`),
      d.received ? undefined : `${d.name}: please send it when you can`, d.received ? undefined : `Still missing: ${d.name}`)),
    ...h.forms.filter((f) => f.status === 'missing').map((f) => claim(`form-${f.id}`, 'Fix first', `${f.name}: missing, but it can wait.`, at(`forms.#${f.id}.status`), `${f.name}: please sign it when you can`, `Still missing: ${f.name}`)),
    ...accounts.map((a, i) => claim(`open-${i + 1}`, 'Request', `Open: ${a.name}.`, at(`accountsWanted.${i}.name`), `Your ${a.name} is open`, a.name)),
  ]
  const missing = [...h.documents.filter((d) => !d.received), ...h.forms.filter((f) => f.status === 'missing')].map((x) => x.name)
  return { household: h, accounts, claims, missing }
})

/** New client: gather paperwork, fill every account form, then open the accounts after both sign-offs. */
export function onboard(world: World, householdId: string) {
  return draft(world, `NEW-${householdId}`, async () => {
    const { household: h, accounts, claims, missing } = await gatherPaperwork(world, householdId)
    const letter = await writeLetter(world, claims, { subject: 'Welcome. Your accounts are open', intro: 'We are glad to have you. Here is where things stand:', closing: 'We will be in touch to plan your first review.' })
    const actions: Action[] = [
      { do: 'custodian', form: { type: 'open', accounts } },
      ...missing.map((name): Action => ({ do: 'task', title: `Collect from ${h.name}: ${name}`, due: addDays(world.firm.today, 14) })),
      { do: 'email' },
    ]
    return { kind: 'onboarding', ref: householdId, householdId, title: `${h.name} new accounts`, claims, letter, actions }
  })
}
