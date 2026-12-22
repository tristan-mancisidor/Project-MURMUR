import { approve, describe, editLetter } from '../src/lifecycle.ts'
import type { Role, Work, WorkKind } from '../src/types.ts'
import { householdOf, personFor, type World } from '../src/world.ts'
import { dayAndTime, keyPoints, queueFor } from '../workflows/queue.ts'
import { start } from '../workflows/index.ts'
import { runServiceSwarm } from '../workflows/service-requests.ts'
import { answerSuggestion, openSuggestions, watch } from '../workflows/watch.ts'

type Pending = { workId: string; version: number }
export type Reply = { say: string; open?: string }

const KIND_WORDS: [RegExp, WorkKind][] = [
  [/follow[- ]?up|after the meeting/, 'followup'],
  [/packet|agenda|prep/, 'prep'],
  [/request|address|beneficiary|withdrawal|money|gift|form/, 'service'],
  [/new account|onboard|new client/, 'onboarding'],
]
const NEGATIVE = /\b(don't|do not|dont|not|never|cancel|stop|wait|no)\b/
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/**
 * Turns one spoken or typed sentence into one step. Signing always takes two turns:
 * a read-back, then the single word "confirm". Anything else drops the pending sign-off.
 */
export class Assistant {
  world: World
  #pending = new Map<Role, Pending>()
  constructor(world: World) { this.world = world }

  async hear(raw: string, role: Role, onScreen?: string): Promise<Reply> {
    const text = raw.toLowerCase().replaceAll('’', "'").replace(/[.,!?]/g, '').replace(/\s+/g, ' ').trim()
    const person = personFor(this.world, role)
    this.world.audit.log(person.name, 'voice', 'said', raw)
    const pending = this.#pending.get(role)
    this.#pending.delete(role)
    let reply: Reply
    try {
      reply = await this.#answer(text, role, pending, onScreen)
    } catch (e) {
      reply = { say: (e as Error).message }
    }
    this.world.audit.log('assistant', 'voice', 'answered', reply.say)
    return reply
  }

  async #answer(text: string, role: Role, pending?: Pending, onScreen?: string): Promise<Reply> {
    const w = this.world
    if (/^(yes )?confirm$/.test(text)) {
      if (!pending) return { say: 'There is nothing to confirm.' }
      const work = await approve(w, pending.workId, pending.version, role)
      return { open: work.id, say: work.status === 'released' ? 'Done.' : 'Signed. The advisor is next.' }
    }
    if (pending && NEGATIVE.test(text)) return { say: 'Okay. Nothing was signed.' }

    if (/^(please |ok |okay )?(approve|sign)\b/.test(text)) {
      if (NEGATIVE.test(text)) return { say: 'Okay. Nothing was signed.' }
      const work = this.#find(text, (x) => x.status === (role === 'paraplanner' ? 'needs paraplanner' : 'needs advisor'), onScreen)
      if (typeof work === 'string') return { say: work }
      this.#pending.set(role, { workId: work.id, version: work.version })
      return { open: work.id, say: `${work.title}: ${work.actions.map(describe).join('. ')}. Say “confirm”.` }
    }
    if (NEGATIVE.test(text)) return { say: 'Okay. I did nothing.' }

    const numbered = /^(accept|dismiss)( suggestion)?( number)? (\d+|one|two|three|four|five)$/.exec(text)
    if (numbered) {
      const n = Number(numbered[4]) || ['one', 'two', 'three', 'four', 'five'].indexOf(numbered[4]!) + 1
      const s = openSuggestions(w)[n - 1]
      if (!s) return { say: `There is no suggestion ${n}.` }
      await answerSuggestion(w, s.id, numbered[1] === 'accept', role)
      return { say: `${numbered[1] === 'accept' ? 'Done' : 'Dismissed'}: ${s.text}` }
    }
    const drop = /^(drop|remove) (item|line) (\d+)\b/.exec(text)
    if (drop) {
      const work = this.#find(text, (x) => x.status !== 'released', onScreen)
      if (typeof work === 'string') return { say: work }
      const line = work.letter.lines[Number(drop[3]) - 1]
      if (!line) return { say: `The email has no line ${drop[3]}.` }
      const next = await editLetter(w, work.id, work.version, role, { drop: line.id })
      return { open: next.id, say: `Removed “${line.text}”. Both must sign again.` }
    }
    if (/what do i have|what's in|read me|tell me about/.test(text) && (this.#household(text) || (onScreen && /\b(this|it)\b/.test(text)))) {
      const work = this.#find(text, () => true, onScreen)
      if (typeof work === 'string') return { say: work }
      return { open: work.id, say: this.#summary(work) }
    }
    if (/\b(brief|my day|good morning|what's next|what do i have)\b/.test(text)) {
      await watch(w)
      const cards = queueFor(w, role), next = w.firm.meetings.find((m) => !m.held)
      return { say: [`${count(cards.length, 'thing')} for you.`, cards[0] && `First: ${cards[0].question}`, next && `Next meeting: ${householdOf(w, next.householdId).name}, ${dayAndTime(w, next)}.`].filter(Boolean).join(' ') }
    }
    if (/(all|every|open) .*requests|service swarm/.test(text)) {
      const { started, failed } = await runServiceSwarm(w)
      const stopped = [...w.work.values()].filter((x) => x.kind === 'service' && x.status === 'blocked').length
      return { say: `${count(started, 'request')} drafted. ${stopped + failed.length} stopped.` }
    }
    if (/^(please )?(prepare|prep|draft|start|build)\b/.test(text)) {
      const kind = KIND_WORDS.find(([re]) => re.test(text))?.[1] ?? 'prep'
      const h = this.#household(text) ?? (kind === 'followup' ? this.#lastHeld() : undefined)
      if (!h) return { say: 'Which client?' }
      const ref = kind === 'onboarding' ? h.id
        : kind === 'service' ? w.firm.requests.find((r) => r.householdId === h.id && !r.done)?.id
        : w.firm.meetings.find((m) => m.householdId === h.id && m.held === (kind === 'followup'))?.id
      if (!ref) return { say: `I found nothing to ${kind === 'followup' ? 'follow up' : 'start'} for ${h.name}.` }
      const work = await start(w, kind, ref)
      return { open: work.id, say: this.#summary(work) }
    }
    return { say: 'Sorry, I missed that.' }
  }

  #household = (text: string) => this.world.firm.households.find((h) => new RegExp(`\\b${h.name.toLowerCase()}s?\\b`).test(text.replaceAll("'s", '')))
  #lastHeld() {
    const m = this.world.firm.meetings.findLast((x) => x.held)
    return this.world.firm.households.find((h) => h.id === m?.householdId)
  }

  /** Finds the one piece of work a sentence means, or returns a question. It never guesses between two. */
  #find(text: string, ok: (w: Work) => boolean, onScreen?: string): Work | string {
    const h = this.#household(text)
    if (!h) {
      // “Sign it” means the card on the screen. Signing still needs the read-back.
      const shown = onScreen && /\b(this|it|line|item)\b/.test(text) ? this.world.work.get(onScreen) : undefined
      return shown && ok(shown) ? shown : 'Which client?'
    }
    const kind = KIND_WORDS.find(([re]) => re.test(text))?.[1]
    const fits = [...this.world.work.values()].filter((x) => x.householdId === h.id && ok(x) && (!kind || x.kind === kind))
    if (fits.length > 1) return `${h.name} has ${fits.length}: ${fits.map((x) => x.title).join(', ')}. Which one?`
    return fits[0] ?? `I have nothing for ${h.name} that is ready for that.`
  }
  #summary(work: Work) {
    if (work.status === 'blocked') return `${work.title} is stopped. ${work.rounds.at(-1)?.[0]?.message ?? ''}`
    const points = keyPoints(work)
    const hidden = work.claims.some((c) => c.internal)
    return `${work.title}. ${(points.length ? points : work.actions.map(describe)).join('. ')}.${hidden ? ' There is a private note on screen.' : ''}`
  }
}
