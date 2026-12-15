// Minimal sequential test harness. No test framework dependency: every check
// runs in order, records its result, and never aborts the whole run.
//
//   await test('PUB-01', 'home renders in every locale', { covers: ['PAGE /[locale]'] }, async () => { ... })
//
// `covers` lists the feature keys (see coverage.mjs) this check exercises; the
// coverage report uses them to prove every page, API method and server action
// is tested. `requires` names capabilities (e.g. 'r2', 'anthropic') — when one
// is missing the check is recorded as SKIP with the reason, not silently dropped.

import fs from 'node:fs'
import path from 'node:path'

export const results = []
let currentSuite = 'misc'
let capabilities = {}
let artifactsDir = 'tests/e2e/artifacts'
let filter = null

export function configure(opts) {
  capabilities = opts.capabilities ?? capabilities
  artifactsDir = opts.artifactsDir ?? artifactsDir
  filter = opts.filter ?? null
  fs.mkdirSync(artifactsDir, { recursive: true })
}

export function suite(name) {
  currentSuite = name
  console.log(`\n━━ ${name} ━━`)
}

export class SkipError extends Error {}
export function skip(reason) {
  throw new SkipError(reason)
}

export function assert(cond, msg) {
  if (!cond) throw new Error(msg)
}
export function assertEq(actual, expected, msg) {
  if (actual !== expected) throw new Error(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`)
}
export function assertStatus(r, expected, what = '') {
  const ok = Array.isArray(expected) ? expected.includes(r.status) : r.status === expected
  if (!ok) {
    const body = typeof r.text === 'string' ? r.text.slice(0, 300).replace(/\s+/g, ' ') : ''
    throw new Error(`${what ? what + ': ' : ''}expected HTTP ${expected}, got ${r.status}${body ? ` — ${body}` : ''}`)
  }
}

/**
 * @param {string} id     stable id, e.g. "API-07"
 * @param {string} title  human description
 * @param {{covers?: string[], requires?: string[], page?: () => any}} opts
 * @param {() => Promise<void>} fn
 */
export async function test(id, title, opts, fn) {
  const covers = opts.covers ?? []
  const rec = { suite: currentSuite, id, title, covers, status: 'PASS', ms: 0, error: null }
  if (filter && !filter.test(id) && !filter.test(title)) return
  const missing = (opts.requires ?? []).filter((c) => !capabilities[c])
  if (missing.length) {
    rec.status = 'SKIP'
    rec.error = `missing capability: ${missing.join(', ')}`
  } else {
    const t0 = Date.now()
    try {
      await fn()
    } catch (err) {
      if (err instanceof SkipError) {
        rec.status = 'SKIP'
        rec.error = err.message
      } else {
        rec.status = 'FAIL'
        rec.error = err?.stack?.split('\n').slice(0, 3).join(' | ') ?? String(err)
        const page = opts.page?.()
        if (page && !page.isClosed?.()) {
          const file = path.join(artifactsDir, `${id}.png`)
          await page.screenshot({ path: file, fullPage: true }).catch(() => {})
          rec.screenshot = file
          rec.url = page.url()
        }
      }
    }
    rec.ms = Date.now() - t0
  }
  results.push(rec)
  const tag = { PASS: '\x1b[32mPASS\x1b[0m', FAIL: '\x1b[31mFAIL\x1b[0m', SKIP: '\x1b[33mSKIP\x1b[0m' }[rec.status]
  console.log(`${tag}  ${id.padEnd(9)} ${title}${rec.status !== 'PASS' && rec.error ? `\n        ↳ ${rec.error}` : ''}`)
  return rec.status === 'PASS'
}

export function writeReport(meta) {
  const counts = { PASS: 0, FAIL: 0, SKIP: 0 }
  for (const r of results) counts[r.status]++
  const json = { ...meta, finishedAt: new Date().toISOString(), counts, results }
  fs.writeFileSync(path.join(artifactsDir, 'report.json'), JSON.stringify(json, null, 2))

  const lines = [
    `# E2E report — ${meta.baseUrl} (${meta.mode})`,
    '',
    `**${counts.PASS} passed · ${counts.FAIL} failed · ${counts.SKIP} skipped** — ${json.finishedAt}`,
    '',
  ]
  const bySuite = new Map()
  for (const r of results) {
    if (!bySuite.has(r.suite)) bySuite.set(r.suite, [])
    bySuite.get(r.suite).push(r)
  }
  for (const [s, rs] of bySuite) {
    lines.push(`## ${s}`, '', '| | ID | Check | Note |', '|---|---|---|---|')
    for (const r of rs) {
      const icon = { PASS: '✅', FAIL: '❌', SKIP: '⏭️' }[r.status]
      const note = (r.error ?? '').replace(/\|/g, '\\|').slice(0, 200) + (r.screenshot ? ` (screenshot: ${r.screenshot})` : '')
      lines.push(`| ${icon} | ${r.id} | ${r.title.replace(/\|/g, '\\|')} | ${note} |`)
    }
    lines.push('')
  }
  fs.writeFileSync(path.join(artifactsDir, 'report.md'), lines.join('\n'))
  return counts
}
