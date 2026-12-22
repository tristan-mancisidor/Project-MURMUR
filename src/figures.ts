import type { Figure, Op, Source, Unit } from './types.ts'
import { usd } from './util.ts'

export const from = (unit: Unit, value: number, source: Source): Figure => ({ unit, value, source })

export function compute(op: Op, n: number[]): number {
  const [a = 0, b = 0] = n
  switch (op) {
    case 'sum': return n.reduce((x, y) => x + y, 0)
    case 'subtract': return a - b
    case 'divide': return Math.round(a / b)
    case 'percent': return Math.round((a / b) * 100)
  }
}
export const derive = (unit: Unit, op: Op, inputs: Figure[]): Figure =>
  ({ unit, op, inputs, value: compute(op, inputs.map((i) => i.value)) })

export const show = (f: Figure) => (f.unit === 'usd' ? usd(f.value) : f.unit === 'pct' ? `${f.value}%` : String(f.value))

/** Follows a path such as `#A-12.priorYearEnd` or `brackets.joint.2.1`. */
export const dig = (data: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((at, key) => {
    if (key.startsWith('#')) return (at as { id: string }[] | undefined)?.find((x) => x.id === key.slice(1))
    return (at as Record<string, unknown> | undefined)?.[key]
  }, data)

/** Works a figure out again from its source records. `read` fetches a record. */
export function recompute(f: Figure, read: (s: Source) => unknown): number {
  if ('op' in f) return compute(f.op, f.inputs.map((i) => recompute(i, read)))
  const v = read(f.source)
  return typeof v === 'number' ? v : NaN
}
/** Money and percent amounts written in a sentence. */
export const amountsIn = (text: string) => text.match(/\$[\d,]*\d|\d+(?:\.\d+)?%/g) ?? []
