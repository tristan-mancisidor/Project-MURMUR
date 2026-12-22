import { mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { draftMail } from '../mocks/outbox.ts'
import { firstBrokenEntry } from '../src/audit.ts'
import { approve, describe, editLetter } from '../src/lifecycle.ts'
import type { Role } from '../src/types.ts'
import { createWorld, type World } from '../src/world.ts'
import { Assistant } from '../voice/assistant.ts'
import { start } from '../workflows/index.ts'
import { holdMeeting } from '../workflows/meeting-followup.ts'
import { confirmCallBack, runServiceSwarm } from '../workflows/service-requests.ts'
import { catchUp, overnight } from '../workflows/catch-up.ts'
import { dayAndTime, queueFor } from '../workflows/queue.ts'
import { answerSuggestion } from '../workflows/watch.ts'

const page = readFileSync(new URL('./index.html', import.meta.url))
const phone = readFileSync(new URL('./phone.html', import.meta.url))
/** The only other files this server gives out. */
const FILES: Record<string, string> = {
  '/theme.css': 'text/css; charset=utf-8', '/flock.js': 'text/javascript; charset=utf-8', '/fonts/newsreader.woff2': 'font/woff2', '/fonts/hanken-grotesk.woff2': 'font/woff2',
}
const MAX_BODY = 10_000

const view = (world: World, role: Role) => {
  return {
  firm: world.firm.firm, today: world.firm.today, people: world.firm.people,
  queue: queueFor(world, role), otherCount: queueFor(world, role === 'advisor' ? 'paraplanner' : 'advisor').length,
  meetings: world.firm.meetings.map((m) => ({ ...m, when: dayAndTime(world, m), name: world.firm.households.find((h) => h.id === m.householdId)?.name, booked: world.tools['notetaker.isBooked'](m.id), prep: world.work.get(`PREP-${m.id}`)?.status })),
  work: [...world.work.values()].map((w) => ({ ...w, steps: w.actions.map(describe), mail: draftMail(world.firm, w) })),
  working: [...world.working], busy: [...world.busy],
  audit: world.audit.entries.slice(-60).reverse(), auditCount: world.audit.entries.length, auditBroken: firstBrokenEntry(world.audit.entries),
  }
}

type Body = Record<string, unknown>
const text = (b: Body, key: string) => {
  const v = b[key]
  if (typeof v !== 'string' || !v) throw new Error(`Missing ${key}`)
  return v
}
const roleOf = (v: unknown): Role => {
  if (v !== 'paraplanner' && v !== 'advisor') throw new Error('Unknown role')
  return v
}

export function createApp(world: World) {
  const assistant = new Assistant(world)
  const routes: Record<string, (b: Body, role: Role) => unknown> = {
    say: (b, role) => assistant.hear(text(b, 'text'), role, typeof b.onScreen === 'string' ? b.onScreen : undefined),
    start: (b) => {
      const kind = text(b, 'kind')
      if (kind !== 'prep' && kind !== 'followup' && kind !== 'service' && kind !== 'onboarding') throw new Error('Unknown kind of work')
      return start(world, kind, text(b, 'ref'))
    },
    swarm: () => runServiceSwarm(world),
    hold: async (b) => { holdMeeting(world, text(b, 'id')) },
    callback: (b, role) => confirmCallBack(world, text(b, 'id'), role),
    approve: (b, role) => approve(world, text(b, 'id'), Number(b.version), role),
    edit: (b, role) => editLetter(world, text(b, 'id'), Number(b.version), role, {
      ...(typeof b.drop === 'string' && { drop: b.drop }), ...(typeof b.add === 'string' && { add: b.add }),
    }),
    suggestion: (b, role) => answerSuggestion(world, text(b, 'id'), b.accept === true, role),
  }

  const HTML = { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" }
  return createServer(async (req, res) => {
    const send = (code: number, body: unknown) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body ?? {}))
    // Only this computer's own page may talk to the server. This stops other websites open in the same browser.
    if (!/^localhost(:\d+)?$/.test(req.headers.host ?? '')) return send(403, { error: 'Open this page at localhost.' })
    const url = new URL(req.url ?? '/', 'http://localhost')
    try {
      if (req.method === 'GET' && url.pathname === '/')
        return res.writeHead(200, HTML).end(page)
      if (req.method === 'GET' && url.pathname === '/phone') return res.writeHead(200, HTML).end(phone)
      if (req.method === 'GET' && Object.hasOwn(FILES, url.pathname))
        return res.writeHead(200, { 'content-type': FILES[url.pathname]! }).end(readFileSync(new URL(`.${url.pathname}`, import.meta.url)))
      if (req.method === 'GET' && url.pathname === '/api/state') return send(200, view(world, roleOf(url.searchParams.get('role'))))
      const name = url.pathname.replace('/api/', '')
      if (req.method === 'POST' && Object.hasOwn(routes, name)) {
        // Browsers cannot send this content type across sites without asking first, and this server never says yes.
        if (req.headers['content-type'] !== 'application/json') return send(415, { error: 'Send JSON.' })
        let raw = ''
        for await (const chunk of req) {
          raw += chunk
          if (raw.length > MAX_BODY) return send(413, { error: 'Too long.' })
        }
        const body = JSON.parse(raw) as Body
        const out = await routes[name]!(body, roleOf(body.role))
        // Signed work can create new work. The agents draft it without being asked.
        await catchUp(world)
        return send(200, out)
      }
      return send(404, { error: 'Not found' })
    } catch (e) {
      return send(400, { error: (e as Error).message })
    }
  })
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  mkdirSync(new URL('../audit/', import.meta.url), { recursive: true })
  const auditFile = `audit/run-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`
  const world = createWorld({ auditFile: fileURLToPath(new URL(`../${auditFile}`, import.meta.url)) })
  await overnight(world)
  world.stepDelayMs = 200
  const port = Number(process.env.PORT ?? 4173)
  createApp(world).listen(port, 'localhost', () => console.log(`Open http://localhost:${port}\nAction log: ${auditFile}`))
}
