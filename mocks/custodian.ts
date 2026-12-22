import type { Gate } from '../src/gate.ts'
import type { Firm, Form, Work } from '../src/types.ts'
import { onceSigned } from './signed.ts'

/** Mock custodian. It takes a form only when both people signed it. */
export const custodian = (firm: Firm, gate: Gate) => {
  const signed = onceSigned(gate, 'Custodian')
  const book = (id: string) => {
    const b = firm.custodian[id]
    if (!b) throw new Error(`Custodian has no household ${id}`)
    return b
  }
  const account = (householdId: string, id: string) => {
    const a = book(householdId).accounts.find((x) => x.id === id)
    if (!a) throw new Error(`Custodian has no account ${id} for ${householdId}`)
    return a
  }

  function apply(householdId: string, form: Form) {
    const household = firm.households.find((h) => h.id === householdId)!
    switch (form.type) {
      case 'address': household.address = form.address; return
      case 'beneficiary': {
        account(householdId, form.accountId)
        const onFile = household.forms.find((f) => f.name === 'Beneficiary form')
        if (onFile) onFile.status = 'on file'
        return
      }
      case 'distribution': {
        const a = account(householdId, form.accountId)
        if (!(form.amount > 0) || form.amount > a.cash) throw new Error('Custodian refused: not enough cash in the account')
        a.cash -= form.amount
        if (a.type === 'ira') a.distributedThisYear = (a.distributedThisYear ?? 0) + form.amount
        book(householdId).movements.push({ id: `V-${householdId}-${book(householdId).movements.length + 1}`, date: firm.today, amount: -form.amount, memo: `Sent to ${form.to}` })
        return
      }
      case 'open': {
        const n = Number(householdId.slice(-1))
        for (const [i, a] of form.accounts.entries())
          book(householdId).accounts.push({ id: `A-${n}${i + 1}`, last4: `0${n}${n}${i + 1}`, ...a, equity: 0, fixed: 0, cash: 0 })
        household.stage = 'client'
      }
    }
  }

  return {
    'custodian.getAccounts': (householdId: string) => book(householdId).accounts,
    'custodian.getMovements': (householdId: string) => book(householdId).movements,
    'custodian.submit': (work: Work) => {
      for (const { form } of signed.take(work, 'custodian')) apply(work.householdId, form)
      signed.finish(work)
      return { confirmation: `MOCK-${work.id}` }
    },
  }
}
