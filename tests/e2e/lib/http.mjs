// Plain HTTP helpers (no browser). Redirects are NOT followed so tests can
// assert on 307/308 responses from the auth/i18n middleware.

export const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

export function makeHttp(baseUrl, timeoutMs = 30_000) {
  async function req(path, opts = {}) {
    const headers = { 'user-agent': BROWSER_UA, ...(opts.headers ?? {}) }
    let body = opts.body
    if (opts.json !== undefined) {
      headers['content-type'] = 'application/json'
      body = JSON.stringify(opts.json)
    }
    const res = await fetch(baseUrl + path, {
      method: opts.method ?? 'GET',
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    })
    const text = await res.text().catch(() => '')
    let json
    try {
      json = JSON.parse(text)
    } catch {}
    return { status: res.status, headers: res.headers, text, json, location: res.headers.get('location') }
  }
  return { req }
}

/** Finds hrefs like /<locale>/novels/<id> in a page's HTML. */
export function extractNovelIds(html) {
  const ids = new Set()
  for (const m of html.matchAll(/href="\/[a-zA-Z-]+\/novels\/([a-z0-9]{20,})"/g)) ids.add(m[1])
  return [...ids]
}

export function extractChapterIds(html, novelId) {
  const ids = []
  const re = new RegExp(`href="/[a-zA-Z-]+/novels/${novelId}/chapters/([a-z0-9]{20,})"`, 'g')
  for (const m of html.matchAll(re)) if (!ids.includes(m[1])) ids.push(m[1])
  return ids
}
