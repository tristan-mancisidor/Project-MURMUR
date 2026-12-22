import { appendFileSync } from 'node:fs'
import { sha256 } from './util.ts'

export type AuditEntry = {
  seq: number; at: string; actor: string
  kind: 'agent' | 'tool' | 'denied' | 'check' | 'human' | 'voice' | 'release'
  action: string; detail: string; prev: string; hash: string
}

const digest = (e: Omit<AuditEntry, 'hash'>) =>
  sha256(JSON.stringify([e.seq, e.at, e.actor, e.kind, e.action, e.detail, e.prev]))

/** Append-only log. Each entry carries the hash of the one before it, so an edited or missing line shows. */
export class Audit {
  entries: AuditEntry[] = []
  file: string | undefined
  constructor(file?: string) { this.file = file }

  log(actor: string, kind: AuditEntry['kind'], action: string, detail = '') {
    const base = {
      seq: this.entries.length + 1, at: new Date().toISOString(), actor, kind, action, detail,
      prev: this.entries.at(-1)?.hash ?? 'start',
    }
    const entry = { ...base, hash: digest(base) }
    if (this.file) appendFileSync(this.file, JSON.stringify(entry) + '\n')
    this.entries.push(entry)
  }
}

/** Returns the seq of the first bad entry, or null when the chain is whole. */
export function firstBrokenEntry(entries: AuditEntry[]): number | null {
  let prev = 'start'
  for (const [i, e] of entries.entries()) {
    if (e.seq !== i + 1 || e.prev !== prev || e.hash !== digest(e)) return i + 1
    prev = e.hash
  }
  return null
}
