import type { Gate } from '../src/gate.ts'
import type { Action, Work } from '../src/types.ts'

/**
 * Lets a tool act once per signed piece of work. Returns the actions of one type from the signed content,
 * so an agent cannot pass in different ones.
 */
export function onceSigned(gate: Gate, toolName: string) {
  const used = new Set<string>()
  return {
    take<K extends Action['do']>(work: Work, kind: K): Extract<Action, { do: K }>[] {
      if (!gate.isOpen(work)) throw new Error(`${toolName} refused: this version does not have both sign-offs`)
      if (used.has(work.id)) throw new Error(`${toolName} refused: already done for ${work.id}`)
      const actions = work.actions.filter((a): a is Extract<Action, { do: K }> => a.do === kind)
      if (!actions.length) throw new Error(`${toolName} refused: nobody signed for this`)
      return actions
    },
    finish: (work: Work) => { used.add(work.id) },
  }
}
