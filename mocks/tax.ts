import { readFileSync } from 'node:fs'
import type { Firm, TaxRules } from '../src/types.ts'

const rules: TaxRules = JSON.parse(readFileSync(new URL('../data/tax-rules-2026.json', import.meta.url), 'utf8'))

/** Stands in for a tax planning tool, in the style of Holistiplan. */
export const tax = (firm: Firm) => ({
  'tax.getRules': (_year: '2026') => rules,
  'tax.getProjection': (householdId: string) => {
    const p = firm.tax[householdId]
    if (!p) throw new Error(`No tax projection for ${householdId}`)
    return p
  },
})
