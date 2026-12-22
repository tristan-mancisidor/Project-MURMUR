import type { Person, Work } from './types.ts'
import { sha256 } from './util.ts'

type SignOff = { hash: string; person: Person }

/** Covers everything a person reads before signing. Any change gives a new hash and voids old sign-offs. */
export const workHash = (w: Work) =>
  sha256(JSON.stringify([w.id, w.kind, w.ref, w.householdId, w.version, w.claims, w.letter, w.report ?? null, w.actions]))

/** Human sign-off, bound to exact content. Tools that change something outside ask this gate, not the agent. */
export class Gate {
  #signOffs: SignOff[] = []

  sign(work: Work, person: Person) {
    const hash = workHash(work)
    if (work.status === 'blocked') throw new Error('This work failed its checks. It cannot be signed.')
    if (work.status === 'released') throw new Error('This work is already released.')
    const roles = this.#rolesFor(hash)
    if (person.role === 'advisor' && !roles.has('paraplanner')) throw new Error('The paraplanner must sign first.')
    if (roles.has(person.role)) throw new Error(`The ${person.role} already signed this version.`)
    this.#signOffs.push({ hash, person })
  }

  isOpen(work: Work) {
    const roles = this.#rolesFor(workHash(work))
    return roles.has('paraplanner') && roles.has('advisor')
  }

  #rolesFor(hash: string) {
    return new Set(this.#signOffs.filter((s) => s.hash === hash).map((s) => s.person.role))
  }
}
