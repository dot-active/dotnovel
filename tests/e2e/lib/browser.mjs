// Playwright helpers. Playwright is resolved at runtime so the rest of the
// suite (HTTP checks, coverage) still runs where no browser is installed.

import { createRequire } from 'node:module'

export async function loadPlaywright() {
  try {
    return await import('playwright')
  } catch {
    // Fall back to a globally installed copy (e.g. cloud containers).
    const require = createRequire(import.meta.url)
    const globalRoot = (await import('node:child_process')).execSync('npm root -g').toString().trim()
    return require(`${globalRoot}/playwright`)
  }
}

// Console noise that is not an app bug (Clerk dev-instance banners, aborted
// prefetches, the 401s that signed-out header widgets expect, …).
const IGNORED_CONSOLE = [
  /Clerk has been loaded with development keys/i,
  /development keys/i,
  /Failed to load resource.*(401|403|404)/i,
  /net::ERR_ABORTED/i,
  /Download the React DevTools/i,
  /\[Fast Refresh\]/i,
  /google-analytics|googletagmanager|gtag/i,
]

/** New context + page that records uncaught page errors and console errors. */
export async function openPage(browser, opts = {}) {
  const context = await browser.newContext({
    locale: 'en-US',
    viewport: opts.viewport ?? { width: 1280, height: 900 },
    ...(opts.device ?? {}),
  })
  const page = await context.newPage()
  page.errors = []
  page.consoleErrors = []
  page.on('pageerror', (e) => page.errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const t = m.text()
    if (!IGNORED_CONSOLE.some((re) => re.test(t))) page.consoleErrors.push(t)
  })
  page.setDefaultTimeout(opts.timeout ?? 20_000)
  return { context, page }
}

/** Throws if the page logged uncaught exceptions since the last call. */
export function assertNoPageErrors(page, where = '') {
  const errs = page.errors.splice(0)
  page.consoleErrors.splice(0)
  if (errs.length) throw new Error(`uncaught page error${where ? ' on ' + where : ''}: ${errs.slice(0, 3).join(' || ')}`)
}

/**
 * fetch() from inside the page, so the request carries the browser's Clerk
 * session exactly like the app's own client code. Refreshes the session token
 * first because Clerk's __session cookie only lives ~60s.
 */
export async function api(page, method, path, body, { form } = {}) {
  return page.evaluate(
    async ({ method, path, body, form }) => {
      try {
        await window.Clerk?.session?.getToken({ skipCache: true })
      } catch {}
      const init = { method, headers: {} }
      if (form) {
        const fd = new FormData()
        for (const [k, v] of Object.entries(form)) {
          if (v && typeof v === 'object' && 'b64' in v) {
            const bin = Uint8Array.from(atob(v.b64), (c) => c.charCodeAt(0))
            fd.append(k, new File([bin], v.name, { type: v.type }))
          } else fd.append(k, v)
        }
        init.body = fd
      } else if (body !== undefined) {
        init.headers['content-type'] = 'application/json'
        init.body = JSON.stringify(body)
      }
      const res = await fetch(path, init)
      const text = await res.text()
      let json
      try {
        json = JSON.parse(text)
      } catch {}
      return { status: res.status, text, json }
    },
    { method, path, body, form }
  )
}

/** Waits until fn() is truthy, polling. */
export async function eventually(fn, { timeout = 15_000, interval = 500, message = 'condition' } = {}) {
  const end = Date.now() + timeout
  let last
  while (Date.now() < end) {
    try {
      last = await fn()
      if (last) return last
    } catch (e) {
      last = e
    }
    await new Promise((r) => setTimeout(r, interval))
  }
  throw new Error(`timed out waiting for ${message}${last instanceof Error ? ': ' + last.message : ''}`)
}

// 1×1 PNG, and a text file posing as an image — for upload validation tests.
export const TINY_PNG = {
  name: 'e2e.png',
  type: 'image/png',
  b64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
}
export const FAKE_TXT = { name: 'e2e.txt', type: 'text/plain', b64: Buffer.from('not an image').toString('base64') }
