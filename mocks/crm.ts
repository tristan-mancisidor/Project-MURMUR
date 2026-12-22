import type { Gate } from '../src/gate.ts'
import type { Firm, Work } from '../src/types.ts'
import { onceSigned } from './signed.ts'

const need = <T>(x: T | undefined, what: string): T => {
  if (x === undefined) throw new Error(`CRM has no ${what}`)
  return x
}

export const crm = (firm: Firm, gate: Gate) => {
  const requests = onceSigned(gate, 'CRM')
  const household = (id: string) => need(firm.households.find((h) => h.id === id), `household ${id}`)
  return {
    'crm.listHouseholds': () => firm.households.map((h) => h.id),
    'crm.listMeetings': () => firm.meetings,
    'crm.listRequests': () => firm.requests.filter((r) => !r.done),
    'crm.getMeeting': (id: string) => need(firm.meetings.find((m) => m.id === id), `meeting ${id}`),
    'crm.getRequest': (id: string) => need(firm.requests.find((r) => r.id === id), `request ${id}`),
    'crm.getHousehold': household,
    'crm.getTasks': (householdId: string) => firm.tasks.filter((t) => t.householdId === householdId && !t.done),
    'crm.logTouch': (householdId: string, summary: string) => {
      const id = `T-${firm.households.flatMap((x) => x.touches).length + 1}`
      household(householdId).touches.push({ id, date: firm.today, kind: 'note', summary })
      return id
    },
    'crm.addTask': (householdId: string, title: string, due: string) => {
      const id = `K-${firm.tasks.length + 1}`
      firm.tasks.push({ id, householdId, title, due, internal: true, done: false })
      return id
    },
    /** Opens service requests that both people signed for. */
    'crm.openRequests': (work: Work) => {
      const actions = requests.take(work, 'request')
      const ids = actions.map(({ ask }) => {
        const id = `R-${firm.requests.length + 1}`
        firm.requests.push({ id, householdId: work.householdId, received: firm.today, channel: 'meeting', ask, calledBack: false, done: false })
        return id
      })
      requests.finish(work)
      return ids
    },
  }
}
