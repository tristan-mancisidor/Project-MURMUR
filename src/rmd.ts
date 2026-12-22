import { derive, from } from './figures.ts'
import type { Account, Figure, Household, TaxRules } from './types.ts'
import { ageInYear } from './util.ts'

export type Rmd = { account: Account; required: Figure; left: Figure; age: number }

/** This year's required withdrawal: last year-end balance divided by the IRS life factor. Null when none is due. */
export function rmdFor(household: Household, account: Account, rules: TaxRules, year: number): Rmd | null {
  if (account.type !== 'ira' || account.priorYearEnd === undefined) return null
  const owner = household.members.find((m) => m.id === account.owner)
  if (!owner) return null
  const age = ageInYear(owner.born, year)
  if (age < rules.rmdStartAge) return null
  const factor = rules.uniformLifetime[String(age)]
  if (factor === undefined) throw new Error(`No life factor for age ${age}`)
  const at = (field: string) => ({ tool: 'custodian.getAccounts', id: household.id, path: `#${account.id}.${field}` })
  const required = derive('usd', 'divide', [
    from('usd', account.priorYearEnd, at('priorYearEnd')),
    from('plain', factor, { tool: 'tax.getRules', id: '2026', path: `uniformLifetime.${age}` }),
  ])
  const left = derive('usd', 'subtract', [required, from('usd', account.distributedThisYear ?? 0, at('distributedThisYear'))])
  return { account, required, left, age }
}
