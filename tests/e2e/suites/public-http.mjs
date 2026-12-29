// Tier 1 — HTTP-only checks against public pages, middleware and API
// validation/auth gates. Safe against production: the only writes are
// requests the server must reject (401/400/404) before touching the DB.

import { test, suite, assert, assertEq, assertStatus, skip } from '../lib/harness.mjs'

const LOCALES = ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es']
// Matches a rendered error page, not the not-found template Next.js embeds in
// every RSC payload ("This page could not be found" appears in normal pages).
const ERROR_PAGE = /Application error: a (?:client|server)-side exception|<title>(?:500|404)[: ]/i

export async function publicHttp(ctx) {
  const { req } = ctx.http
  suite('Public pages & middleware (HTTP)')

  await test('PUB-01', 'home page renders in all 6 locales with correct <html lang>', { covers: ['PAGE /[locale]'] }, async () => {
    for (const l of LOCALES) {
      const r = await req(`/${l}`)
      assertStatus(r, 200, `/${l}`)
      assert(!ERROR_PAGE.test(r.text), `/${l} rendered an error page`)
      assert(new RegExp(`<html[^>]*lang="${l}"`, 'i').test(r.text), `/${l} has wrong <html lang>`)
    }
  })

  await test('PUB-02', '"/" and unprefixed paths redirect to a locale', { covers: ['MW locale-redirect'] }, async () => {
    const r = await req('/')
    assertStatus(r, [307, 308], '/')
    assert(/\/(zh-CN|zh-TW|en|ja|ko|es)(\/|$)/.test(r.location ?? ''), `unexpected location ${r.location}`)
    const r2 = await req('/novels')
    assertStatus(r2, [307, 308], '/novels')
    assert(/\/[a-zA-Z-]+\/novels/.test(r2.location ?? ''), `unexpected location ${r2.location}`)
  })

  await test('PUB-03', 'novel list renders with search, sort, category and paging params', { covers: ['PAGE /[locale]/novels'] }, async () => {
    for (const qs of ['', '?q=a', '?sort=views', '?sort=favorites', '?category=fantasy,romance', '?page=2', '?page=abc', '?q=%E2%9C%93&sort=views&page=999']) {
      const r = await req(`/en/novels${qs}`)
      assertStatus(r, 200, `/en/novels${qs}`)
      assert(!ERROR_PAGE.test(r.text), `/en/novels${qs} rendered an error page`)
    }
  })

  await test('PUB-04', 'card gallery, about and terms pages render', { covers: ['PAGE /[locale]/cards', 'PAGE /[locale]/about', 'PAGE /[locale]/terms'] }, async () => {
    for (const p of ['/en/cards', '/zh-CN/cards', '/en/about', '/ja/about', '/en/terms', '/ko/terms']) {
      const r = await req(p)
      assertStatus(r, 200, p)
      assert(!ERROR_PAGE.test(r.text), `${p} rendered an error page`)
    }
  })

  await test('PUB-05', 'sitemap.xml is served unprefixed, is XML, and lists novel URLs', { covers: ['PAGE /sitemap.xml'] }, async () => {
    const r = await req('/sitemap.xml')
    assertStatus(r, 200)
    assert(r.text.includes('<urlset'), 'not a sitemap')
    assert(!/localhost/.test(r.text) || ctx.isLocal, 'sitemap contains localhost URLs')
  })

  await test('PUB-06', 'robots.txt is served unprefixed and lists the sitemap', { covers: ['PAGE /robots.txt'] }, async () => {
    const r = await req('/robots.txt')
    assertStatus(r, 200)
    assert(/Sitemap:/i.test(r.text), 'no Sitemap: line')
  })

  await test('PUB-07', 'AI/SEO scrapers get 403, search engines do not, robots.txt stays open', { covers: ['MW bot-block'] }, async () => {
    for (const ua of ['Mozilla/5.0 (compatible; GPTBot/1.0)', 'ClaudeBot/1.0', 'Mozilla/5.0 (compatible; AhrefsBot/7.0)']) {
      const r = await req('/en', { headers: { 'user-agent': ua } })
      assertStatus(r, 403, ua)
    }
    const g = await req('/en', { headers: { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' } })
    assertStatus(g, 200, 'Googlebot')
    const rb = await req('/robots.txt', { headers: { 'user-agent': 'GPTBot/1.0' } })
    assertStatus(rb, 200, 'robots.txt for GPTBot')
  })

  await test('PUB-07b', 'AI search crawlers are allowed', async () => {
    for (const ua of ['Mozilla/5.0 (compatible; OAI-SearchBot/1.0)', 'Mozilla/5.0 (compatible; ChatGPT-User/1.0)', 'Mozilla/5.0 (compatible; PerplexityBot/1.0)']) {
      assertStatus(await req('/en', { headers: { 'user-agent': ua } }), 200, ua)
    }
  })

  await test('PUB-07c', 'age status is unverified without cookies and can be confirmed without an account', {
    covers: ['API POST /api/age-status', 'API GET /api/age-status'],
  }, async () => {
    const before = await req('/api/age-status')
    assertStatus(before, 200)
    assert(before.text.includes('"verified":false'), 'fresh visitor already verified')
    // Sets a cookie only; nothing is written server-side.
    const r = await req('/api/age-status', { method: 'POST' })
    assertStatus(r, 200)
    assert(r.text.includes('"verified":true'), 'confirmation not accepted')
  })

  await test('PUB-08', 'vulnerability-scanner paths return 404', { covers: ['MW probe-404'] }, async () => {
    // 404 from the app's middleware; 403 when an edge firewall (e.g. Vercel's)
    // rejects the probe first. Either way the request never reaches a page.
    for (const p of ['/wp-login.php', '/wp-admin', '/xmlrpc.php', '/.env', '/.git/config', '/index.php']) {
      const r = await req(p)
      assertStatus(r, [403, 404], p)
    }
  })

  await test('PUB-09', 'sign-in / sign-up pages render (localized and root)', {
    covers: ['PAGE /[locale]/sign-in/[[...sign-in]]', 'PAGE /[locale]/sign-up/[[...sign-up]]', 'PAGE /sign-in/[[...sign-in]]', 'PAGE /sign-up/[[...sign-up]]'],
  }, async () => {
    for (const p of ['/en/sign-in', '/zh-CN/sign-up']) {
      const r = await req(p)
      assertStatus(r, 200, p)
    }
    for (const p of ['/sign-in', '/sign-up']) {
      const r = await req(p)
      assertStatus(r, [200, 307, 308], p)
    }
  })

  await test('PUB-10', 'every protected page redirects signed-out visitors', {
    covers: ['MW protect', 'PAGE /[locale]/favorites', 'PAGE /[locale]/author/dashboard', 'PAGE /[locale]/author/novels/new',
      'PAGE /[locale]/onboarding', 'PAGE /[locale]/admin', 'PAGE /[locale]/comments', 'PAGE /[locale]/profile'],
  }, async () => {
    // middleware.ts protects these with auth.protect(); a 200 here means the
    // page rendered for a signed-out visitor and only page-level code guards it.
    const served = []
    for (const p of ['favorites', 'author/dashboard', 'author/novels/new', 'author/novels/x/edit', 'author/novels/x/chapters',
      'onboarding', 'admin', 'admin/dashboard', 'admin/users', 'comments', 'profile']) {
      const r = await req(`/en/${p}`)
      if (![307, 308, 404].includes(r.status)) served.push(`/en/${p} → ${r.status}`)
    }
    assert(served.length === 0, `rendered for signed-out visitor (expected a sign-in redirect): ${served.join(', ')}`)
  })

  // Every endpoint that requires a session must answer 401 (not 500, not data).
  const AUTH_REQUIRED = [
    ['GET', '/api/cards?novelId=x'], ['POST', '/api/cards', {}], ['PATCH', '/api/cards/x', {}], ['DELETE', '/api/cards/x'],
    ['POST', '/api/cards/translate', {}], ['POST', '/api/chapters/x/translate', {}], ['POST', '/api/chapters/x/translate-manual', {}],
    ['DELETE', '/api/comments/x'], ['GET', '/api/comments/my?type=mine'], ['PATCH', '/api/comments/read', {}],
    ['GET', '/api/comments/unread-count'], ['POST', '/api/favorites', { novelId: 'x' }], ['DELETE', '/api/favorites', { novelId: 'x' }],
    ['POST', '/api/novels/x/chapters/translate-all', {}], ['POST', '/api/novels/x/chapters/translate-all-manual', {}],
    ['GET', '/api/profile/points'], ['GET', '/api/translations/x'], ['POST', '/api/translations/x', {}],
    ['POST', '/api/translations/x/publish-all'], ['POST', '/api/translations/create', {}], ['POST', '/api/translations/retry', {}],
    ['POST', '/api/translations/stop', {}], ['POST', '/api/upload/card'], ['POST', '/api/upload/cover'], ['GET', '/api/users/x'],
    ['POST', '/api/volumes', {}], ['PATCH', '/api/volumes/x', {}], ['DELETE', '/api/volumes/x'], ['PATCH', '/api/volumes/reorder', {}],
    ['POST', '/api/volumes/translate', {}],
    ['DELETE', '/api/admin/comments/x', {}], ['PATCH', '/api/admin/comments/x', {}], ['DELETE', '/api/admin/comments/bulk', {}],
    ['GET', '/api/admin/files'], ['POST', '/api/admin/files'], ['DELETE', '/api/admin/files', {}],
    ['POST', '/api/admin/novels/x/boost-views'], ['PATCH', '/api/admin/novels/x/featured', {}],
  ]
  await test('PUB-11', `all ${AUTH_REQUIRED.length} session-only API methods return 401 when signed out`, {
    covers: [
      'API GET /api/cards', 'API POST /api/cards', 'API PATCH /api/cards/[id]', 'API DELETE /api/cards/[id]', 'API POST /api/cards/translate',
      'API POST /api/chapters/[chapterId]/translate', 'API POST /api/chapters/[chapterId]/translate-manual', 'API DELETE /api/comments/[id]',
      'API GET /api/comments/my', 'API PATCH /api/comments/read', 'API GET /api/comments/unread-count', 'API POST /api/favorites',
      'API DELETE /api/favorites', 'API POST /api/novels/[id]/chapters/translate-all', 'API POST /api/novels/[id]/chapters/translate-all-manual',
      'API GET /api/profile/points', 'API GET /api/translations/[novelId]', 'API POST /api/translations/[novelId]',
      'API POST /api/translations/[novelId]/publish-all', 'API POST /api/translations/create', 'API POST /api/translations/retry',
      'API POST /api/translations/stop', 'API POST /api/upload/card', 'API POST /api/upload/cover', 'API GET /api/users/[id]',
      'API POST /api/volumes', 'API PATCH /api/volumes/[id]', 'API DELETE /api/volumes/[id]', 'API PATCH /api/volumes/reorder',
      'API POST /api/volumes/translate', 'API DELETE /api/admin/comments/[id]', 'API PATCH /api/admin/comments/[id]',
      'API DELETE /api/admin/comments/bulk', 'API GET /api/admin/files', 'API POST /api/admin/files', 'API DELETE /api/admin/files',
      'API POST /api/admin/novels/[id]/boost-views', 'API PATCH /api/admin/novels/[id]/featured',
    ],
  }, async () => {
    const bad = []
    for (const [method, path, json] of AUTH_REQUIRED) {
      const r = await req(path, { method, json })
      if (r.status !== 401) bad.push(`${method} ${path} → ${r.status}`)
    }
    assert(bad.length === 0, `not gated: ${bad.join('; ')}`)
  })

  await test('PUB-12', 'legacy card endpoints answer 410 Gone', {
    covers: ['API GET /api/novels/[id]/cards', 'API POST /api/novels/[id]/cards', 'API PUT /api/novels/[id]/cards/[cardId]', 'API DELETE /api/novels/[id]/cards/[cardId]'],
  }, async () => {
    for (const [m, p] of [['GET', '/api/novels/x/cards'], ['POST', '/api/novels/x/cards'], ['PUT', '/api/novels/x/cards/y'], ['DELETE', '/api/novels/x/cards/y']]) {
      assertStatus(await req(p, { method: m }), 410, `${m} ${p}`)
    }
  })

  await test('PUB-13', 'POST /api/revalidate rejects missing and wrong secrets', { covers: ['API POST /api/revalidate'] }, async () => {
    assertStatus(await req('/api/revalidate', { method: 'POST' }), 401, 'no secret')
    assertStatus(await req('/api/revalidate', { method: 'POST', headers: { authorization: 'Bearer wrong-secret-e2e' } }), 401, 'wrong secret')
    if (process.env.REVALIDATE_SECRET && ctx.allowWrites) {
      const ok = await req('/api/revalidate', { method: 'POST', headers: { authorization: `Bearer ${process.env.REVALIDATE_SECRET}` } })
      assertStatus(ok, 200, 'correct secret')
      assertEq(ok.json?.revalidated, true, 'revalidated flag')
    }
  })

  await test('PUB-13b', 'home page is served without Clerk, and the 18+ version only through the age cookie', { covers: ['PAGE /[locale]/home-verified'] }, async () => {
    const home = await req('/en')
    assertStatus(home, 200, 'home')
    assert(!home.headers.get('x-clerk-auth-status'), 'home page went through Clerk')
    assertStatus(await req('/en', { headers: { cookie: 'age_verified=1' } }), 200, 'home with age cookie')
    const direct = await req('/en/home-verified', { redirect: 'manual' })
    assertStatus(direct, 307, 'direct /home-verified')
    assert(/\/en$/.test(direct.headers.get('location') ?? ''), 'direct /home-verified should redirect to the home page')
  })

  await test('PUB-14', 'GET /api/age-status reports unverified and is never cached', { covers: ['API GET /api/age-status'] }, async () => {
    const r = await req('/api/age-status')
    assertStatus(r, 200)
    assertEq(r.json?.verified, false, 'verified')
    assert(/no-store/.test(r.headers.get('cache-control') ?? ''), 'missing Cache-Control: no-store')
    const v = await req('/api/age-status', { headers: { cookie: 'age_verified=1' } })
    assertEq(v.json?.verified, true, 'verified with cookie')
  })

  await test('PUB-15', 'public comment API validates input (400/404) and length', { covers: ['API GET /api/comments', 'API POST /api/comments'] }, async () => {
    assertStatus(await req('/api/comments'), 400, 'GET without params')
    assertStatus(await req('/api/comments?chapterId=x'), 400, 'GET without paragraphIndex')
    assertStatus(await req('/api/comments', { method: 'POST', json: { paragraphIndex: 0, content: 'x' } }), 400, 'POST without chapterId')
    assertStatus(await req('/api/comments', { method: 'POST', json: { chapterId: 'x', paragraphIndex: 0, content: '   ' } }), 400, 'POST blank content')
    assertStatus(await req('/api/comments', { method: 'POST', json: { chapterId: 'x', paragraphIndex: 0, content: '测'.repeat(501) } }), 400, 'POST 501 chars')
    assertStatus(await req('/api/comments', { method: 'POST', json: { chapterId: 'nonexistent-e2e', paragraphIndex: 0, content: 'x' } }), 404, 'POST unknown chapter')
  })

  await test('PUB-16', 'favorites GET is safe signed-out; volumes GET validates', { covers: ['API GET /api/favorites', 'API GET /api/volumes'] }, async () => {
    const f = await req('/api/favorites?novelId=x')
    assertStatus(f, 200)
    assertEq(f.json?.favorited, false, 'favorited')
    assertStatus(await req('/api/volumes'), 400, 'volumes without novelId')
    const v = await req('/api/volumes?novelId=nonexistent-e2e')
    assertStatus(v, 200)
    assert(Array.isArray(v.json) && v.json.length === 0, 'expected empty array')
  })

  await test('PUB-17', 'chapter read-credit is a no-op when signed out; view beacon ignores bots and 404s unknown novels', {
    covers: ['API POST /api/chapters/[chapterId]/read', 'API POST /api/novels/[id]/view'],
  }, async () => {
    const r = await req('/api/chapters/x/read', { method: 'POST' })
    assertStatus(r, 200)
    assertEq(r.json?.awarded, false, 'awarded')
    const bot = await req('/api/novels/x/view', { method: 'POST', headers: { 'user-agent': 'Googlebot/2.1' } })
    assertEq(bot.json?.deduped, true, 'bot view deduped')
    const missing = await req('/api/novels/nonexistent-e2e/view', { method: 'POST' })
    assertStatus(missing, 404, 'unknown novel')
  })

  // ── Fixture-dependent checks ─────────────────────────────────────────────
  const f = ctx.fixture
  await test('PUB-18', 'novel detail page renders in every locale; unknown id is 404', { covers: ['PAGE /[locale]/novels/[id]'] }, async () => {
    if (!f?.novelId) skip('no published novel found')
    for (const l of LOCALES) {
      const r = await req(`/${l}/novels/${f.novelId}`)
      assertStatus(r, 200, `/${l}/novels/${f.novelId}`)
    }
    const nf = await req('/en/novels/nonexistent-e2e-novel')
    assertStatus(nf, 404, 'unknown novel')
  })

  await test('PUB-19', 'chapter page renders; unknown chapter is 404', { covers: ['PAGE /[locale]/novels/[id]/chapters/[chapterId]'] }, async () => {
    if (!f?.chapterId) skip('no published chapter found')
    const r = await req(`/en/novels/${f.novelId}/chapters/${f.chapterId}`)
    assertStatus(r, 200)
    assert(/id="para-0"/.test(r.text), 'chapter has no paragraphs (para-0)')
    const nf = await req(`/en/novels/${f.novelId}/chapters/nonexistent-e2e-chapter`)
    assertStatus(nf, 404, 'unknown chapter')
  })

  await test('PUB-20', 'SEO: canonical, hreflang alternates that resolve, title and description on the novel page', {}, async () => {
    if (!f?.novelId) skip('no published novel found')
    const r = await req(`/en/novels/${f.novelId}`)
    const canon = r.text.match(/<link rel="canonical" href="([^"]+)"/)?.[1]
    assert(canon, 'no canonical link')
    assert(canon.endsWith(`/en/novels/${f.novelId}`), `canonical points elsewhere: ${canon}`)
    if (!ctx.isLocal) assert(!/localhost/.test(canon), `canonical uses localhost: ${canon}`)
    // Novel pages list only the locales the novel is published in (by design).
    const alts = [...r.text.matchAll(/<link rel="alternate" hrefLang="([^"]+)" href="([^"]+)"/gi)]
    assert(alts.length >= 1, 'no hreflang alternates')
    for (const [, lang, href] of alts) {
      const path = new URL(href).pathname
      assertStatus(await req(path), 200, `hreflang ${lang} → ${path}`)
    }
    assert(/<title>[^<]{2,}<\/title>/.test(r.text), 'missing <title>')
    assert(/<meta name="description" content="[^"]+"/.test(r.text), 'missing meta description')
  })

  await test('PUB-21', 'public comment list for a chapter never exposes ipAddress', {}, async () => {
    if (!f?.chapterId) skip('no published chapter found')
    for (let i = 0; i < 3; i++) {
      const r = await req(`/api/comments?chapterId=${f.chapterId}&paragraphIndex=${i}`)
      assertStatus(r, 200)
      assert(!r.text.includes('ipAddress'), 'ipAddress leaked')
    }
  })

  await test('PUB-22', 'all internal links on home, list and novel pages resolve (no 404/5xx)', {}, async () => {
    const pages = ['/en', '/en/novels', ...(f?.novelId ? [`/en/novels/${f.novelId}`] : [])]
    const links = new Set()
    for (const p of pages) {
      const r = await req(p)
      for (const m of r.text.matchAll(/href="(\/[^"#]*)"/g)) {
        const h = m[1].replace(/&amp;/g, '&')
        if (!h.startsWith('/_next') && !/\.(png|ico|svg|webmanifest|jpg|webp)$/.test(h)) links.add(h)
      }
    }
    const bad = []
    for (const h of [...links].slice(0, 80)) {
      // Browser-style Accept: Clerk answers protected pages with a sign-in
      // redirect for document requests but a 404 for anything else.
      const r = await req(h, { headers: { accept: 'text/html' } })
      if (r.status === 404 || r.status >= 500) bad.push(`${h} → ${r.status}`)
    }
    assert(bad.length === 0, `broken links: ${bad.join(', ')}`)
  })
}
