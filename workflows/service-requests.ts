import { runAgent } from '../src/agents.ts'
import { derive, from, show } from '../src/figures.ts'
import { ASK_NAME, draft, writeLetter } from '../src/lifecycle.ts'
import { rmdFor } from '../src/rmd.ts'
import type { Claim, Figure, Form, Role, Source, Work } from '../src/types.ts'
import { niceDate } from '../src/util.ts'
import { householdOf, personFor, type World } from '../src/world.ts'

type Filled = { form: Form; claims: Claim[] }

const fillForm = (world: World, requestId: string) => runAgent(world, 'form-clerk', `Fill the form for ${requestId}`, (ctx): Filled => {
  const r = ctx.call('crm.getRequest', requestId)
  const h = ctx.call('crm.getHousehold', r.householdId)
  const accounts = ctx.call('custodian.getAccounts', h.id)
  const claims: Claim[] = []
  const at = (path: string): Source => ({ tool: 'crm.getRequest', id: r.id, path })
  const add = (id: string, text: string, sources: Source[], figures: Figure[] = [], client?: string, short?: string) =>
    claims.push({ id, agent: 'form-clerk', section: 'Request', text, figures, sources, ...(client && { client }), ...(short && { short }) })
  const account = (id: string) => {
    const a = accounts.find((x) => x.id === id)
    if (!a) throw new Error(`${h.name} has no account ${id}`)
    return a
  }
  add('req', `Came in ${niceDate(r.received)} by ${r.channel}.${r.calledBack ? ' A person called the client to confirm.' : ''}`, [at('channel')], [], undefined,
    `Asked on ${niceDate(r.received)} by ${r.channel}${r.calledBack ? '. A person called to confirm' : ''}`)

  const ask = r.ask
  switch (ask.type) {
    case 'address':
      add('req-address', `New address: ${ask.address}. Old address: ${h.address}.`, [at('ask.address')], [], 'We updated your mailing address', `New address: ${ask.address}`)
      return { claims, form: { type: 'address', address: ask.address } }
    case 'beneficiary': {
      const shares = ask.people.map((p, i) => from('pct', p.share, at(`ask.people.${i}.share`)))
      add('req-people', `${account(ask.accountId).name}: ${ask.people.map((p, i) => `${p.name} ${show(shares[i]!)}`).join(', ')}.`, [at('ask.accountId')], shares, `We updated the beneficiaries on your ${account(ask.accountId).name}`, `For ${account(ask.accountId).name}`)
      return { claims, form: { type: 'beneficiary', accountId: ask.accountId, people: ask.people } }
    }
    case 'move': {
      const amount = from('usd', ask.amount, at('ask.amount'))
      add('req-move', `Move ${show(amount)} from ${account(ask.accountId).name} to the bank ending ${ask.bankLast4}.`, [at('ask.bankLast4')], [amount], 'We sent the money you asked for to your bank', `From ${account(ask.accountId).name}`)
      return { claims, form: { type: 'distribution', reason: 'move', accountId: ask.accountId, amount: ask.amount, to: `bank ending ${ask.bankLast4}` } }
    }
    case 'rmd':
    case 'qcd': {
      const a = account(ask.accountId)
      const rmd = rmdFor(h, a, ctx.call('tax.getRules', '2026'), Number(world.firm.today.slice(0, 4)))
      if (!rmd) throw new Error(`${a.name} has no required withdrawal this year`)
      const to = ask.type === 'qcd' ? ask.payee : `bank ending ${ask.bankLast4}`
      add('req-rmd', `${a.name}: send the rest of this year’s required withdrawal, ${show(rmd.left)}, to ${to}.`, [at('ask.accountId')], [rmd.left],
        ask.type === 'qcd' ? `We sent the gift from your IRA to ${to}` : 'We sent the rest of this year’s required IRA withdrawal to your bank')
      const cash = from('usd', a.cash, { tool: 'custodian.getAccounts', id: h.id, path: `#${a.id}.cash` })
      const after = derive('usd', 'subtract', [cash, rmd.left])
      add('req-cash', `Cash in the account: ${show(cash)}. After this: ${show(after)}.`, [at('ask.accountId')], [cash, after], undefined, `${show(after)} of cash stays in ${a.name}`)
      return { claims, form: { type: 'distribution', reason: ask.type, accountId: a.id, amount: rmd.left.value, to } }
    }
  }
})

export function handleRequest(world: World, requestId: string): Promise<Work> {
  return draft(world, `REQ-${requestId}`, async () => {
    const r = world.tools['crm.getRequest'](requestId)
    if (r.done) throw new Error('This request is already done.')
    const h = householdOf(world, r.householdId)
    const { form, claims } = await fillForm(world, requestId)
    const letter = await writeLetter(world, claims, { subject: `Your ${ASK_NAME[r.ask.type]} is done`, intro: 'We finished this for you:', closing: 'Tell us right away if you did not ask for this.' })
    return { kind: 'service', ref: requestId, householdId: h.id, title: `${h.name} ${ASK_NAME[r.ask.type]}`, claims, letter, actions: [{ do: 'custodian', form }, { do: 'email' }] }
  })
}

/** The swarm: one clerk per open request, all at once. A failure in one does not stop the rest. */
export async function runServiceSwarm(world: World) {
  const ids = await runAgent(world, 'service-lead', 'Hand out the open requests', (ctx) => ctx.call('crm.listRequests').map((r) => r.id))
  const todo = ids.filter((id) => !world.work.has(`REQ-${id}`) && !world.busy.has(`REQ-${id}`))
  const results = await Promise.allSettled(todo.map((id) => handleRequest(world, id)))
  const failed = results.flatMap((r, i) => (r.status === 'rejected' ? [`${todo[i]}: ${(r.reason as Error).message}`] : []))
  return { started: todo.length, failed }
}

/** A person says that they called the client. Then a clerk drafts the request again. */
export async function confirmCallBack(world: World, requestId: string, role: Role) {
  const r = world.firm.requests.find((x) => x.id === requestId)
  if (!r || r.done) throw new Error('No open request to confirm.')
  r.calledBack = true
  world.audit.log(personFor(world, role).name, 'human', 'called the client back', requestId)
  return handleRequest(world, requestId)
}
