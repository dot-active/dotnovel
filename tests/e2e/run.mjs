#!/usr/bin/env node
// Full-site E2E runner.
//
//   node tests/e2e/run.mjs                    # read-only checks (safe for production)
//   node tests/e2e/run.mjs --mode=full        # + reader / author / admin flows (writes data)
//   node tests/e2e/run.mjs --only=AUTH-0      # filter by test id / title (regex)
//   node tests/e2e/run.mjs --suites=http,ui   # pick suites
//
// Env:
//   BASE_URL                 target (default http://localhost:3000)
//   CLERK_SECRET_KEY         full mode: Clerk *development* instance secret key (sk_test_…)
//   DATABASE_URL             full mode: same DB the app uses — must be a test DB / Neon branch
//   E2E_ALLOW_REMOTE_WRITES  =1 to allow full mode against a non-localhost BASE_URL
//   E2E_ALLOW_LIVE_CLERK     =1 to allow a sk_live_ key (never do this against real users)
//   R2_* / ANTHROPIC_API_KEY / TRIGGER_SECRET_KEY / REVALIDATE_SECRET
//                            enable the checks that depend on them (else SKIP)
//   E2E_HEADED=1             show the browser
//
// Output: tests/e2e/artifacts/report.md, report.json, <ID>.png for failures.
// Exit code 1 if any check failed.

import { configure, writeReport, results } from './lib/harness.mjs'
import { makeHttp, extractNovelIds, extractChapterIds } from './lib/http.mjs'

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=')
    return [k, v ?? 'true']
  })
)
const mode = args.mode ?? 'readonly'
const baseUrl = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '')
const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(baseUrl)
const suites = (args.suites ?? (mode === 'full' ? 'http,ui,reader,author,admin' : 'http,ui')).split(',')

if (mode === 'full' && !isLocal && process.env.E2E_ALLOW_REMOTE_WRITES !== '1') {
  console.error(`Refusing full (writing) mode against ${baseUrl}. Run against a local server backed by a test database, or set E2E_ALLOW_REMOTE_WRITES=1 for a disposable preview deployment.`)
  process.exit(2)
}

const capabilities = {
  writes: mode === 'full',
  clerk: !!process.env.CLERK_SECRET_KEY,
  db: !!process.env.DATABASE_URL,
  r2: !!(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY),
  anthropic: !!process.env.ANTHROPIC_API_KEY,
  trigger: !!process.env.TRIGGER_SECRET_KEY,
}
configure({ capabilities, filter: args.only ? new RegExp(args.only, 'i') : null })

const http = makeHttp(baseUrl)
const runId = `${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).slice(2, 7)}`

// Find an existing published, non-adult novel with ≥1 chapter to read from.
async function discoverFixture() {
  if (process.env.TEST_NOVEL_ID && process.env.TEST_CHAPTER_ID) {
    return { novelId: process.env.TEST_NOVEL_ID, chapterId: process.env.TEST_CHAPTER_ID, chapterIds: [process.env.TEST_CHAPTER_ID] }
  }
  const candidates = new Set()
  for (const p of ['/en/novels', '/en', '/en/novels?sort=views']) {
    const r = await http.req(p).catch(() => null)
    if (r?.status === 200) extractNovelIds(r.text).forEach((id) => candidates.add(id))
  }
  for (const novelId of [...candidates].slice(0, 15)) {
    const r = await http.req(`/en/novels/${novelId}`)
    if (r.status !== 200) continue
    const chapterIds = extractChapterIds(r.text, novelId)
    if (chapterIds.length) return { novelId, chapterId: chapterIds[0], chapterIds }
  }
  return null
}

console.log(`E2E ${mode} run ${runId} → ${baseUrl}`)
console.log(`capabilities: ${Object.entries(capabilities).map(([k, v]) => `${k}=${v ? 'yes' : 'no'}`).join(' ')}`)

const ctx = { baseUrl, isLocal, http, runId, mode, allowWrites: mode === 'full', capabilities, fixture: await discoverFixture() }
console.log(ctx.fixture ? `fixture: novel ${ctx.fixture.novelId}, chapter ${ctx.fixture.chapterId}` : 'fixture: none found (fixture checks will SKIP)')

let browser
async function getBrowser() {
  if (!browser) {
    const { loadPlaywright } = await import('./lib/browser.mjs')
    const pw = await loadPlaywright()
    browser = await pw.chromium.launch({ headless: process.env.E2E_HEADED !== '1' })
    ctx.devices = pw.devices
  }
  return browser
}

try {
  if (suites.includes('http')) await (await import('./suites/public-http.mjs')).publicHttp(ctx)
  if (suites.includes('ui')) await (await import('./suites/public-ui.mjs')).publicUi(ctx, await getBrowser())
  if (mode === 'full') {
    const { fullFlows } = await import('./suites/flows.mjs')
    await fullFlows(ctx, await getBrowser(), suites)
  }
} catch (err) {
  console.error('\nRunner crashed:', err)
  results.push({ suite: 'runner', id: 'RUNNER', title: 'runner crashed', covers: [], status: 'FAIL', error: String(err?.stack ?? err) })
} finally {
  await browser?.close().catch(() => {})
}

const counts = writeReport({ baseUrl, mode, runId, capabilities, fixture: ctx.fixture })
console.log(`\n${counts.PASS} passed, ${counts.FAIL} failed, ${counts.SKIP} skipped — report: tests/e2e/artifacts/report.md`)
process.exit(counts.FAIL ? 1 : 0)
