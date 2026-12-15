#!/usr/bin/env node
// Feature inventory + coverage gate.
//
// Builds the list of every feature of the site straight from the source tree:
//   PAGE   <route>            every app/**/page.tsx, plus robots.txt / sitemap.xml
//   API    <METHOD> <route>   every exported HTTP method of every app/api/**/route.ts
//   ACTION <name>             every exported server action ('use server' files)
//   MW     <behaviour>        the middleware behaviours listed below
// …then checks that some test in tests/e2e/suites declares it in `covers: [...]`.
//
// Usage: node tests/e2e/coverage.mjs [--json]
// Exit 1 when anything is uncovered — a new page/API/action without a test.

import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..')

const MIDDLEWARE_FEATURES = [
  'MW locale-redirect', // "/" and unprefixed paths → /<locale>/…
  'MW protect', // protected pages redirect signed-out visitors
  'MW onboarding-redirect', // signed-in w/o onboarding cookie → /onboarding
  'MW bot-block', // AI/SEO scrapers → 403
  'MW probe-404', // /wp-*, *.php, /.env → 404
]

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else out.push(p)
  }
  return out
}

function routeOf(file) {
  const rel = path.relative(path.join(ROOT, 'app'), path.dirname(file)).split(path.sep)
  const parts = rel.filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith('_'))
  return '/' + parts.join('/')
}

export function inventory() {
  const files = walk(path.join(ROOT, 'app'))
  const features = []
  for (const f of files) {
    const base = path.basename(f)
    if (base === 'page.tsx') features.push(`PAGE ${routeOf(f)}`)
    if (base === 'robots.ts') features.push('PAGE /robots.txt')
    if (base === 'sitemap.ts') features.push('PAGE /sitemap.xml')
    if (base === 'route.ts') {
      const src = fs.readFileSync(f, 'utf8')
      for (const m of src.matchAll(/export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE)\b/g)) {
        features.push(`API ${m[1]} ${routeOf(f)}`)
      }
    }
  }
  const actionFiles = [...walk(path.join(ROOT, 'lib')), ...files].filter((f) => /\.(ts|tsx)$/.test(f))
  for (const f of actionFiles) {
    const src = fs.readFileSync(f, 'utf8')
    if (/^['"]use server['"]/m.test(src)) {
      for (const m of src.matchAll(/export\s+async\s+function\s+(\w+)/g)) features.push(`ACTION ${m[1]}`)
    }
    // inline server actions: async function foo(...) { 'use server' … }
    for (const m of src.matchAll(/async\s+function\s+(\w+)\s*\([^)]*\)\s*\{\s*['"]use server['"]/g)) {
      features.push(`ACTION ${m[1]}`)
    }
  }
  features.push(...MIDDLEWARE_FEATURES)
  return [...new Set(features)].sort()
}

export function declaredCovers() {
  const dir = path.join(ROOT, 'tests/e2e/suites')
  const covered = new Set()
  for (const f of fs.readdirSync(dir)) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8')
    // Feature keys are quoted strings starting with PAGE/API/ACTION/MW.
    for (const m of src.matchAll(/['"`]((?:PAGE \/|API (?:GET|POST|PUT|PATCH|DELETE) \/|ACTION |MW )[^'"`\s]*)['"`]/g)) covered.add(m[1])
  }
  return covered
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const all = inventory()
  const covered = declaredCovers()
  const missing = all.filter((f) => !covered.has(f))
  const unknown = [...covered].filter((c) => !all.includes(c))
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ total: all.length, missing, unknown }, null, 2))
  } else {
    console.log(`Features found: ${all.length}  covered: ${all.length - missing.length}  missing: ${missing.length}`)
    for (const m of missing) console.log(`  MISSING  ${m}`)
    for (const u of unknown) console.log(`  STALE    ${u}   (declared in a test but no longer exists)`)
  }
  process.exit(missing.length || unknown.length ? 1 : 0)
}
