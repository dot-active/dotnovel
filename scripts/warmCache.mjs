#!/usr/bin/env node
// Warms the public-page data cache (lib/publicData.ts) by requesting every
// published novel and chapter page once, so crawlers that later walk the long
// tail of pages hit the cache instead of waking the Neon compute.
//
//   node scripts/warmCache.mjs [--base https://www.novelphere.com]
//                              [--crawl | --paths paths.txt] [--concurrency 3]
//
// Page list, in order of preference:
//   --crawl   read the site itself: novel pages from /sitemap.xml, then every
//             chapter linked from each novel page. Needs no credentials, so the
//             post-deploy GitHub Action (.github/workflows/warm-cache.yml) uses it.
//   --paths   one path per line from a file.
//   otherwise built from the database (DATABASE_URL, read from the environment
//             or .env/.env.local).
// Home and novel list pages for every locale are always added.
//
// Every deploy starts Vercel's page cache empty, so run this after each one;
// otherwise crawlers regenerate the pages one by one, each waking the database.
//
// The requests only fetch HTML; no page JavaScript runs, so view counts, author
// points and analytics are not affected. A cookie jar carries the Clerk
// handshake cookies (so the handshake happens once, not per page) and an
// age_verified cookie (so adult pages render instead of redirecting).

import fs from 'node:fs'
import path from 'node:path'

const LOCALES = ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es']
const UA = 'Mozilla/5.0 (compatible; dotnovel-cache-warmer/1.0)'

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? fallback : process.argv[i + 1]
}

const BASE = arg('base', 'https://www.novelphere.com').replace(/\/$/, '')
const CONCURRENCY = Number(arg('concurrency', '3'))
const PATHS_FILE = arg('paths')
const CRAWL = process.argv.includes('--crawl')

function loadEnvFiles() {
  for (const file of ['.env.local', '.env']) {
    const p = path.join(process.cwd(), file)
    if (!fs.existsSync(p)) continue
    for (const line of fs.readFileSync(p, 'utf-8').split('\n')) {
      const t = line.trim()
      const i = t.indexOf('=')
      if (!t || t.startsWith('#') || i === -1) continue
      const key = t.slice(0, i).trim()
      if (!process.env[key]) process.env[key] = t.slice(i + 1).trim().replace(/^["']|["']$/g, '')
    }
  }
}

async function pathsFromDatabase() {
  loadEnvFiles()
  if (!process.env.DATABASE_URL) throw new Error('No --paths file and DATABASE_URL is not set')
  const { neon } = await import('@neondatabase/serverless')
  const sql = neon(process.env.DATABASE_URL)
  const rows = await sql`
    select '/' || nt.locale || '/novels/' || n.id as p
      from novel_translations nt join novels n on n.id = nt."novelId"
     where n."publishStatus" = 'published'
    union all
    select '/' || ct.locale || '/novels/' || n.id || '/chapters/' || c.id
      from chapter_translations ct
      join chapters c on c.id = ct."chapterId"
      join novels n on n.id = c."novelId"
     where ct.status = 'published' and n."publishStatus" = 'published'`
  return rows.map((r) => r.p)
}

// ── Minimal per-host cookie jar ────────────────────────────────────────────
const jar = new Map() // host -> Map(name -> value)

function storeCookies(url, res) {
  const host = new URL(url).hostname
  const cookies = jar.get(host) ?? new Map()
  for (const c of res.headers.getSetCookie?.() ?? []) {
    const [pair] = c.split(';')
    const i = pair.indexOf('=')
    if (i > 0) cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim())
  }
  jar.set(host, cookies)
}

function cookieHeader(url, { ageVerified }) {
  const cookies = new Map(jar.get(new URL(url).hostname) ?? [])
  if (new URL(url).origin === BASE) {
    if (ageVerified) cookies.set('age_verified', '1')
    else cookies.delete('age_verified')
  }
  return [...cookies].map(([k, v]) => `${k}=${v}`).join('; ')
}

async function get(pathname, { ageVerified = true, wantBody = false } = {}) {
  let url = BASE + pathname
  for (let hop = 0; hop < 8; hop++) {
    const res = await fetch(url, {
      redirect: 'manual',
      headers: {
        'user-agent': UA,
        accept: 'text/html',
        cookie: cookieHeader(url, { ageVerified }),
      },
      signal: AbortSignal.timeout(60_000),
    })
    storeCookies(url, res)
    const location = res.headers.get('location')
    if (res.status >= 300 && res.status < 400 && location) {
      await res.arrayBuffer()
      url = new URL(location, url).toString()
      continue
    }
    const body = wantBody ? await res.text() : (await res.arrayBuffer(), undefined)
    return { status: res.status, finalUrl: url, body }
  }
  return { status: 'too-many-redirects', finalUrl: url }
}

/** Runs fn over items, `limit` at a time. */
async function pool(items, limit, fn) {
  let next = 0
  await Promise.all(
    Array.from({ length: limit }, async () => {
      while (next < items.length) await fn(items[next++])
    })
  )
}

/**
 * Novel pages from the sitemap, plus every chapter each novel page links to.
 * Chapters inside collapsed volumes are not in the rendered list, but their
 * links are in the page's RSC payload (as /novels/<id>/chapters/<cid>,
 * without the locale), so the whole HTML is scanned.
 */
async function pathsFromSite() {
  const sitemap = await get('/sitemap.xml', { wantBody: true })
  if (sitemap.status !== 200) throw new Error(`sitemap.xml returned ${sitemap.status}`)
  const novelPage = new RegExp(`^/(${LOCALES.join('|')})/novels/([a-z0-9]+)$`)
  const novels = []
  for (const [, loc] of sitemap.body.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const m = new URL(loc).pathname.match(novelPage)
    if (m) novels.push({ path: m[0], locale: m[1], id: m[2] })
  }
  if (novels.length === 0) throw new Error('no novel pages found in sitemap.xml')

  const paths = new Set(novels.map((n) => n.path))
  await pool(novels, CONCURRENCY, async (n) => {
    const page = await get(n.path, { wantBody: true })
    if (page.status !== 200 || !page.body) return
    // Rejoin the RSC payload chunks so links split across two chunks are whole.
    const body = page.body.replace(/"\]\)<\/script><script>self\.__next_f\.push\(\[1,"/g, '')
    // IDs are 25-character cuids. The RSC payload is split into chunks, so a
    // link can be cut off mid-ID; only take complete ones.
    const chapterLink = new RegExp(`/novels/${n.id}/chapters/([a-z0-9]{25})(?![a-z0-9])`, 'g')
    for (const [, chapterId] of body.matchAll(chapterLink)) {
      paths.add(`/${n.locale}/novels/${n.id}/chapters/${chapterId}`)
    }
  })
  console.log(`Crawl found ${novels.length} novel pages and ${paths.size - novels.length} chapter pages`)
  return [...paths]
}

async function main() {
  // One request first so the Clerk handshake cookies exist before fanning out.
  await get('/zh-CN')

  const pages = CRAWL
    ? await pathsFromSite()
    : PATHS_FILE
      ? fs.readFileSync(PATHS_FILE, 'utf-8').split('\n').map((s) => s.trim()).filter(Boolean)
      : await pathsFromDatabase()

  // Lists and home are cached per age-verification state; warm both variants.
  const listPages = LOCALES.flatMap((l) => [`/${l}`, `/${l}/novels`])
  const jobs = [
    ...listPages.map((p) => ({ p, ageVerified: false })),
    ...listPages.map((p) => ({ p, ageVerified: true })),
    ...pages.map((p) => ({ p, ageVerified: true })),
  ]

  console.log(`Warming ${jobs.length} pages on ${BASE} (concurrency ${CONCURRENCY})`)
  const started = Date.now()
  const statuses = {}
  const failures = []
  let next = 0
  let done = 0

  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++]
      let result
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          result = await get(job.p, job)
        } catch (err) {
          result = { status: `error: ${err.message}`, finalUrl: job.p }
        }
        if (result.status === 200) break
      }
      statuses[result.status] = (statuses[result.status] ?? 0) + 1
      if (result.status !== 200) failures.push(`${result.status} ${job.p} -> ${result.finalUrl}`)
      if (++done % 100 === 0) {
        console.log(`${done}/${jobs.length} done, ${Math.round((Date.now() - started) / 1000)}s`)
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker))
  console.log(`Finished in ${Math.round((Date.now() - started) / 1000)}s`, statuses)
  if (failures.length) console.log('Not 200:\n' + failures.slice(0, 50).join('\n'))
  // A few 404s (a chapter unpublished since the list was built) are fine;
  // many failures mean the warm-up itself is broken, so fail the CI job.
  if (failures.length > jobs.length * 0.05) process.exitCode = 1
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
