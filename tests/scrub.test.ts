import assert from 'node:assert/strict'
import { test } from 'node:test'
import { scan } from '../scripts/scrub.ts'

test('scrub finds each kind of private data', () => {
  assert.deepEqual(scan('mail me at pat@realmail.com'), ['email address'])
  assert.deepEqual(scan('host 10.1.2.3'), ['IP address'])
  assert.deepEqual(scan('/Users/pat/code'), ['local path'])
  assert.deepEqual(scan('ghp_abcdefghijklmnopqrstuvwx'), ['key or token'])
  assert.deepEqual(scan('apiKey: "abcdef123"'), ['password or secret'])
  assert.deepEqual(scan('Hello BigFirm team', ['bigfirm']), ['private word'])
})
test('scrub lets fake data through', () => {
  assert.deepEqual(scan('robin.alder@example.com, $180,000, 2026-11-17, http://localhost:4173'), [])
})
