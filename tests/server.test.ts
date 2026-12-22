import assert from 'node:assert/strict'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'
import { createWorld } from '../src/world.ts'
import { createApp } from '../web/server.ts'

const world = createWorld()
const app = createApp(world)
let port = 0
before(() => new Promise<void>((r) => app.listen(0, 'localhost', () => { port = (app.address() as AddressInfo).port; r() })))
after(() => app.close())

const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Promise<{ code: number; text: string }>((ok, fail) => {
    const req = request({ host: 'localhost', port, method, path, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      let text = ''
      res.on('data', (d) => { text += d }).on('end', () => ok({ code: res.statusCode!, text }))
    })
    req.on('error', fail).end(body === undefined ? undefined : JSON.stringify(body))
  })

test('page and one full sign-off work over HTTP', async () => {
  for (const path of ['/', '/phone', '/theme.css', '/flock.js', '/fonts/newsreader.woff2', '/fonts/hanken-grotesk.woff2']) assert.equal((await call('GET', path)).code, 200)
  assert.equal((await call('GET', '/fonts/newsreader-LICENSE.txt')).code, 404)
  assert.equal((await call('POST', '/api/start', { role: 'paraplanner', kind: 'prep', ref: 'M-1' })).code, 200)
  for (const role of ['paraplanner', 'advisor']) assert.equal((await call('POST', '/api/approve', { role, id: 'PREP-M-1', version: 1 })).code, 200)
  const state = JSON.parse((await call('GET', '/api/state?role=advisor')).text)
  assert.equal(state.work[0].status, 'released')
})
test('it refuses other hosts, other content types, unknown roles and unknown routes', async () => {
  assert.equal((await call('GET', '/api/state?role=advisor', undefined, { host: 'evil.example' })).code, 403)
  assert.equal((await call('POST', '/api/swarm', { role: 'advisor' }, { 'content-type': 'text/plain' })).code, 415)
  assert.equal((await call('POST', '/api/swarm', { role: 'boss' })).code, 400)
  assert.equal((await call('POST', '/api/constructor', { role: 'advisor' })).code, 404)
  assert.equal((await call('POST', '/api/say', { role: 'advisor', text: 'x'.repeat(20_000) })).code, 413)
})
