import type { Gate } from '../src/gate.ts'
import type { Report, Work } from '../src/types.ts'
import { onceSigned } from './signed.ts'

/** Secure client file share. Dollar amounts go here, never in email. */
export const vault = (gate: Gate) => {
  const signed = onceSigned(gate, 'Client vault')
  const files: { workId: string; householdId: string; report: Report }[] = []
  return {
    'vault.publish': (work: Work) => {
      signed.take(work, 'vault')
      if (!work.report) throw new Error('Client vault refused: no report to share')
      files.push({ workId: work.id, householdId: work.householdId, report: structuredClone(work.report) })
      signed.finish(work)
      return { file: work.report.title }
    },
    'vault.list': () => files,
  }
}
