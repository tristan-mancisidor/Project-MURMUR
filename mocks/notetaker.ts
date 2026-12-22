import type { Gate } from '../src/gate.ts'
import type { Firm, Work } from '../src/types.ts'
import { onceSigned } from './signed.ts'

/** AI note taker. It joins only with client consent and both sign-offs. */
export const notetaker = (firm: Firm, gate: Gate) => {
  const signed = onceSigned(gate, 'Note taker')
  const booked = new Set<string>()
  return {
    'notetaker.schedule': (work: Work) => {
      const [action] = signed.take(work, 'notetaker')
      if (!firm.households.find((h) => h.id === work.householdId)?.recordingConsent)
        throw new Error('Note taker refused: no recording consent on file')
      booked.add(action!.meetingId)
      signed.finish(work)
      return { meetingId: action!.meetingId }
    },
    'notetaker.isBooked': (meetingId: string) => booked.has(meetingId),
    'notetaker.getNotes': (meetingId: string) => {
      const notes = firm.notes[meetingId]
      if (!notes || !booked.has(meetingId) || !firm.meetings.find((m) => m.id === meetingId)?.held)
        throw new Error('No recorded notes for this meeting')
      return notes
    },
  }
}
