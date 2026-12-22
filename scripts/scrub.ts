/**
 * Looks for keys, personal data and machine details in every file and in every commit.
 * Put private words to look for (names, firms) in `.scrub-terms`, one per line. Git ignores that file.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const RULES: [string, RegExp][] = [
  ['key or token', /sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w+|AKIA[A-Z0-9]{16}|AIza[\w-]{30,}|xox[abpr]-[\w-]+|-----BEGIN [A-Z ]*PRIVATE KEY/],
  ['password or secret', /\b(password|passwd|secret|api_?key|token)\b["']?\s*[:=]\s*["'][^"']{6,}["']/i],
  ['IP address', /\b(?!0\.0\.0\.0)(?:\d{1,3}\.){3}\d{1,3}\b/],
  ['local path', /\/Users\/\w+|\/home\/\w+|[A-Z]:\\Users\\/],
  ['social security number', /\b\d{3}-\d{2}-\d{4}\b/],
  ['phone number', /\b\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/],
]
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g
const SAFE_EMAIL = /@example\.com$|@users\.noreply\.github\.com$|^noreply@/

export function scan(text: string, terms: string[] = []): string[] {
  const found = RULES.filter(([, re]) => re.test(text)).map(([name]) => name)
  if ((text.match(EMAIL) ?? []).some((e) => !SAFE_EMAIL.test(e))) found.push('email address')
  const low = text.replace(EMAIL, (e) => (SAFE_EMAIL.test(e) ? '' : e)).toLowerCase()
  if (terms.some((t) => low.includes(t.toLowerCase()))) found.push('private word')
  return found
}

if (import.meta.main) {
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 })
  const terms = existsSync('.scrub-terms') ? readFileSync('.scrub-terms', 'utf8').split('\n').map((t) => t.trim()).filter(Boolean) : []
  const hits: string[] = []
  const lines = (where: string, text: string) => text.split('\n').forEach((line, i) => {
    // Package checksums are long random text, not secrets.
    if (/^[+\s]*"(integrity|resolved)":/.test(line)) return
    for (const what of scan(line, terms)) hits.push(`${where}:${i + 1} ${what}`)
  })
  // The tests hold made-up bad values on purpose. Only private words matter there.
  const isScrubTest = (f: string) => f === 'tests/scrub.test.ts'
  const files = git('ls-files', '--cached', '--others', '--exclude-standard').split('\n').filter(Boolean)
  for (const f of files) if (!isScrubTest(f) && !/\.(png|gif|woff2)$/.test(f)) lines(f, readFileSync(f, 'utf8'))
  const commits = git('rev-list', '--all').split('\n').filter(Boolean)
  for (const c of commits) lines(`commit ${c.slice(0, 7)}`, git('show', '--format=%an%n%ae%n%cn%n%ce%n%B', c, '--', '.', ':!tests/scrub.test.ts'))
  if (!terms.length) console.log('Note: no .scrub-terms file, so private words were not checked.')
  console.log(hits.length ? hits.join('\n') : `Clean: ${files.length} files and ${commits.length} commits.`)
  if (hits.length) process.exitCode = 1
}
