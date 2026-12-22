import type { Gate } from '../src/gate.ts'
import type { Firm, Work } from '../src/types.ts'
import { onceSigned } from './signed.ts'

export type Mail = { workId: string; to: string[]; subject: string; body: string }

export function draftMail(firm: Firm, work: Work): Mail {
  const h = firm.households.find((x) => x.id === work.householdId)
  if (!h) throw new Error('This work points to a missing household')
  const { subject, intro, lines, closing, disclosure } = work.letter
  return {
    workId: work.id, to: h.members.map((p) => p.email), subject,
    body: [
      `Hi ${h.members.map((p) => p.first).join(' and ')},`, '', intro, '',
      ...lines.map((a, i) => `${i + 1}. ${a.text}`), '', closing, '', disclosure,
    ].join('\n'),
  }
}

/** Client email. It builds the message from the signed work, so an agent cannot swap the words. Nothing leaves this machine. */
export const outbox = (firm: Firm, gate: Gate) => {
  const signed = onceSigned(gate, 'Outbox')
  const sent: Mail[] = []
  return {
    'outbox.send': (work: Work) => {
      signed.take(work, 'email')
      const mail = draftMail(firm, work)
      sent.push(mail)
      signed.finish(work)
      return mail
    },
    'outbox.list': () => sent,
  }
}
