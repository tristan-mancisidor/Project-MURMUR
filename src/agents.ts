import { readdirSync, readFileSync } from 'node:fs'
import type { World } from './world.ts'
import type { Tools } from './tools.ts'

export type AgentDef = { name: string; description: string; tools: string[]; brief: string }

const dir = new URL('../agents/', import.meta.url)

export function parseAgent(text: string): AgentDef {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text)
  if (!m) throw new Error('Agent file needs front matter')
  const field = (k: string) => new RegExp(`^${k}:[ \\t]*(.*)$`, 'm').exec(m[1]!)?.[1]?.trim()
  const name = field('name'), description = field('description'), tools = field('tools')
  if (!name || !description || tools === undefined) throw new Error('Agent file needs name, description and tools')
  return { name, description, tools: tools.split(',').map((t) => t.trim()).filter(Boolean), brief: m[2]!.trim() }
}

export const loadAgents = () =>
  new Map(readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => {
    const def = parseAgent(readFileSync(new URL(f, dir), 'utf8'))
    return [def.name, def] as const
  }))

/** What an agent holds while it works. The only way to a tool is `call`, which enforces the agent's file. */
export type AgentContext = {
  call: <K extends keyof Tools>(tool: K, ...args: Parameters<Tools[K]>) => ReturnType<Tools[K]>
}

/** Runs one agent's job: enforces its tool list and logs start, each tool call, and finish or failure. */
export async function runAgent<T>(world: World, name: string, job: string, work: (ctx: AgentContext) => T | Promise<T>): Promise<T> {
  const def = world.agents.get(name)
  if (!def) throw new Error(`No agent file for ${name}`)
  world.audit.log(name, 'agent', 'start', job)
  world.working.add(name)
  try {
    if (world.stepDelayMs) await new Promise((r) => setTimeout(r, world.stepDelayMs * (0.6 + Math.random())))
    const result = await work({
      call: (tool, ...args) => {
        if (!def.tools.includes(tool)) {
          world.audit.log(name, 'denied', tool, 'Not on this agent’s tool list')
          throw new Error(`${name} may not use ${tool}`)
        }
        world.audit.log(name, 'tool', tool, args.map((a) => (typeof a === 'string' ? a : 'id' in a! ? a.id : 'with changes')).join(', '))
        const fn = world.tools[tool] as (...a: unknown[]) => never
        return structuredClone(fn(...args))
      },
    })
    world.audit.log(name, 'agent', 'done', job)
    return result
  } catch (e) {
    world.audit.log(name, 'agent', 'failed', (e as Error).message)
    throw e
  } finally {
    world.working.delete(name)
  }
}
