// Tier 3 — signed-in flows for the three roles (reader, author, admin).
// WRITES DATA: run only against a local server backed by a test database
// (a Neon branch) and a Clerk *development* instance. Everything created is
// tagged "[E2E] <runId>" / "e2e-<runId>" and removed in the cleanup step,
// with a database sweep as a fallback when DATABASE_URL is set.
//
// Order matters: the author creates the novel the reader then uses, and the
// admin moderates what both produced. If an early step fails, dependent
// checks SKIP with a reason rather than cascading into noise.

import { test, suite, assert, assertEq, assertStatus, skip } from '../lib/harness.mjs'
import { openPage, api, assertNoPageErrors, eventually, TINY_PNG, FAKE_TXT } from '../lib/browser.mjs'
import { ensureUser, signInPage, getUser, unbanUser } from '../lib/clerk.mjs'
import { en } from '../lib/messages.mjs'

const PARAGRAPHS = (n, extra = '') =>
  Array.from({ length: n }, (_, i) => `Paragraph ${i + 1} of an end-to-end test chapter.${i === 0 ? extra : ''}`).join('\n\n')

export async function fullFlows(ctx, browser, suites) {
  const { baseUrl, runId, http } = ctx
  const S = {} // shared state between steps
  const TAG = `[E2E] ${runId}`
  const CARD_NAME = `Zephyrion${runId.slice(-5)}`

  let prisma = null
  if (process.env.DATABASE_URL) {
    try {
      const { PrismaClient } = await import('@prisma/client')
      prisma = new PrismaClient()
    } catch (e) {
      console.log(`(database checks disabled: ${e.message})`)
    }
  }
  const needDb = () => {
    if (!prisma) skip('DATABASE_URL not set — database assertion skipped')
  }

  // ── Setup ─────────────────────────────────────────────────────────────────
  suite('Setup: test users and sessions')
  const roles = {}
  const ok = await test('SET-01', 'create/reset reader, author and admin users in Clerk and sign each in', { requires: ['clerk'] }, async () => {
    const users = {
      reader: await ensureUser({ email: 'e2e-reader+clerk_test@example.com', firstName: 'E2E Reader', publicMetadata: {} }),
      author: await ensureUser({ email: 'e2e-author+clerk_test@example.com', firstName: 'E2E Author', publicMetadata: {} }),
      admin: await ensureUser({ email: 'e2e-admin+clerk_test@example.com', firstName: 'E2E Admin', publicMetadata: { role: 'admin', isAdult: true } }),
    }
    for (const [role, user] of Object.entries(users)) {
      const { context, page } = await openPage(browser)
      page.on('dialog', (d) => d.accept()) // confirm() prompts in delete/clear-cache flows
      await signInPage(page, baseUrl, user.id)
      roles[role] = { user, context, page }
    }
    // The admin skips onboarding; reader and author go through it as tests.
    const host = new URL(baseUrl).hostname
    await roles.admin.context.addCookies([
      { name: 'onboarding_done', value: '1', domain: host, path: '/' },
      { name: 'age_verified', value: '1', domain: host, path: '/' },
    ])
  })
  if (!ok) {
    console.log('Signed-in suites skipped: setup failed.')
    return
  }
  const R = roles.reader.page
  const A = roles.author.page
  const M = roles.admin.page
  const at = (p) => ({ page: () => p })

  // A second, anonymous browser for signed-out interactions inside these flows.
  const anon = await openPage(browser)

  try {
    // ── Author: onboarding, novel + chapters ───────────────────────────────
    suite('Author: onboarding, novel and chapter authoring')

    await test('AUT-01', 'new user hitting /author is sent to onboarding; confirming 18+ sets the age cookie', {
      ...at(A), covers: ['MW onboarding-redirect', 'PAGE /[locale]/onboarding', 'ACTION completeOnboarding'],
    }, async () => {
      await A.goto(`${baseUrl}/en/author/dashboard`)
      await A.waitForURL(/\/en\/onboarding/)
      await A.getByRole('checkbox').check()
      await A.getByRole('button', { name: en.onboarding.confirm }).click()
      await A.waitForURL((u) => !u.pathname.includes('/onboarding'))
      const s = await api(A, 'GET', '/api/age-status')
      assertEq(s.json?.verified, true, 'age verified after onboarding')
      const u = await getUser(roles.author.user.id)
      assertEq(u.public_metadata?.isAdult, true, 'Clerk publicMetadata.isAdult')
      assertNoPageErrors(A, 'onboarding')
    })

    await test('AUT-02', 'dashboard renders and links to "create novel"', { ...at(A), covers: ['PAGE /[locale]/author/dashboard'] }, async () => {
      await A.goto(`${baseUrl}/en/author/dashboard`, { waitUntil: 'networkidle' })
      await A.getByRole('link', { name: en.author.createNovel }).first().click()
      await A.waitForURL(/\/en\/author\/novels\/new/)
      assertNoPageErrors(A, 'dashboard')
    })

    await test('AUT-03', 'create a novel through the form (title, synopsis, category, language)', {
      ...at(A), covers: ['PAGE /[locale]/author/novels/new', 'ACTION createNovel'],
    }, async () => {
      await A.goto(`${baseUrl}/en/author/novels/new`, { waitUntil: 'networkidle' })
      S.title = `${TAG} Novel`
      await A.locator('input[name="title"]').fill(S.title)
      await A.locator('textarea[name="description"]').fill(`Synopsis written by the E2E suite (${runId}). It mentions ${CARD_NAME}.`)
      const cat = A.locator('input[name="categoryIds"]').first()
      if (await cat.count()) await cat.check({ force: true })
      await A.locator('select[name="sourceLocale"]').selectOption('en')
      await A.locator('form button[type="submit"]').click()
      await A.waitForURL(/\/author\/novels\/[a-z0-9]+\/chapters\/new/, { timeout: 30_000 })
      S.novelId = A.url().match(/novels\/([a-z0-9]+)\/chapters/)[1]
      assertNoPageErrors(A, 'create novel')
    })

    await test('AUT-04', 'add chapters: publish & continue, publish, save as draft', {
      ...at(A), covers: ['PAGE /[locale]/author/novels/[id]/chapters/new', 'ACTION createChapter'],
    }, async () => {
      if (!S.novelId) skip('no novel')
      const add = async (title, content, button) => {
        await A.locator('input[name="title"]').fill(title)
        await A.locator('textarea[name="content"]').fill(content)
        await A.getByRole('button', { name: button, exact: true }).click()
      }
      await A.goto(`${baseUrl}/en/author/novels/${S.novelId}/chapters/new`, { waitUntil: 'networkidle' })
      await add(`${TAG} Ch1`, PARAGRAPHS(4, ` The hero met ${CARD_NAME}.`), en.author.form.submitAndContinue)
      await A.waitForURL(/chapters\/new\?order=2/)
      await A.waitForLoadState('networkidle')
      await add(`${TAG} Ch2`, PARAGRAPHS(3), en.author.form.submitChapter)
      await A.waitForURL((u) => !u.pathname.endsWith('/new'), { timeout: 30_000 })
      await A.goto(`${baseUrl}/en/author/novels/${S.novelId}/chapters/new?order=3`, { waitUntil: 'networkidle' })
      await add(`${TAG} Ch3 draft`, PARAGRAPHS(2), en.author.form.saveDraft)
      await A.waitForURL((u) => !u.pathname.endsWith('/new'), { timeout: 30_000 })
      assertNoPageErrors(A, 'add chapters')
    })

    await test('AUT-05', 'a duplicate chapter number shows a form error instead of crashing', at(A), async () => {
      if (!S.novelId) skip('no novel')
      await A.goto(`${baseUrl}/en/author/novels/${S.novelId}/chapters/new?order=1`, { waitUntil: 'networkidle' })
      await A.locator('input[name="order"]').fill('1')
      await A.locator('input[name="title"]').fill(`${TAG} dup`)
      await A.locator('textarea[name="content"]').fill('dup')
      await A.getByRole('button', { name: en.author.form.submitChapter, exact: true }).click()
      await A.getByText(/already in use/i).waitFor()
      assert(A.url().includes('/chapters/new'), 'navigated away despite the error')
    })

    await test('AUT-06', 'chapter list shows all 3 chapters including the draft', {
      ...at(A), covers: ['PAGE /[locale]/author/novels/[id]/chapters'],
    }, async () => {
      if (!S.novelId) skip('no novel')
      await A.goto(`${baseUrl}/en/author/novels/${S.novelId}/chapters`, { waitUntil: 'networkidle' })
      const links = A.locator(`a[href*="/author/novels/${S.novelId}/chapters/"][href$="/edit"]`)
      const hrefs = await links.evaluateAll((as) => as.map((a) => a.getAttribute('href')))
      S.chapterIds = [...new Set(hrefs.map((h) => h.match(/chapters\/([a-z0-9]+)\/edit/)[1]))]
      assertEq(S.chapterIds.length, 3, 'chapter count')
      await A.getByText(en.author.draft).first().waitFor()
      S.chapterId = S.chapterIds[0]
      assertNoPageErrors(A, 'chapter list')
    })

    await test('AUT-07', 'published chapters are public, the draft is not', {}, async () => {
      if (!S.chapterIds) skip('no chapters')
      const pub = await http.req(`/en/novels/${S.novelId}`)
      assertStatus(pub, 200, 'novel page')
      assert(pub.text.includes(`${TAG} Ch1`), 'chapter 1 missing from the public table of contents')
      assert(!pub.text.includes(`${TAG} Ch3 draft`), 'draft chapter is visible to the public')
    })

    await test('AUT-08', 'edit a chapter title and save', {
      ...at(A), covers: ['PAGE /[locale]/author/novels/[id]/chapters/[chapterId]/edit', 'ACTION updateChapter'],
    }, async () => {
      if (!S.chapterIds) skip('no chapters')
      await A.goto(`${baseUrl}/en/author/novels/${S.novelId}/chapters/${S.chapterIds[1]}/edit`, { waitUntil: 'networkidle' })
      await A.locator('input[name="title"]').fill(`${TAG} Ch2 edited`)
      await A.getByRole('button', { name: en.author.form.saveChanges }).click()
      await eventually(async () => (await http.req(`/en/novels/${S.novelId}/chapters/${S.chapterIds[1]}`)).text.includes(`${TAG} Ch2 edited`), {
        timeout: 30_000, message: 'edited title on the public chapter page',
      })
      assertNoPageErrors(A, 'edit chapter')
    })

    await test('AUT-09', 'volumes API: create, list, rename, reorder, delete', {
      ...at(A), covers: ['API POST /api/volumes', 'API GET /api/volumes', 'API PATCH /api/volumes/[id]', 'API PATCH /api/volumes/reorder', 'API DELETE /api/volumes/[id]'],
    }, async () => {
      if (!S.novelId) skip('no novel')
      const v1 = await api(A, 'POST', '/api/volumes', { novelId: S.novelId, translations: { en: { title: `${TAG} Vol A` } } })
      assertStatus(v1, 200, 'create A')
      const v2 = await api(A, 'POST', '/api/volumes', { novelId: S.novelId, translations: { en: { title: `${TAG} Vol B` } } })
      assertStatus(v2, 200, 'create B')
      S.volumeIds = [v1.json.id, v2.json.id]
      const list = await http.req(`/api/volumes?novelId=${S.novelId}`)
      assertEq(list.json?.length, 2, 'volume count')
      const ren = await api(A, 'PATCH', `/api/volumes/${v1.json.id}`, { translations: { en: { title: `${TAG} Vol A2` } } })
      assertStatus(ren, 200, 'rename')
      assertEq(ren.json.translations[0]?.title, `${TAG} Vol A2`, 'renamed title')
      assertStatus(await api(A, 'PATCH', '/api/volumes/reorder', { novelId: S.novelId, volumeIds: [v2.json.id, v1.json.id] }), 200, 'reorder')
      const after = await http.req(`/api/volumes?novelId=${S.novelId}`)
      assertEq(after.json[0].id, v2.json.id, 'first volume after reorder')
      assertStatus(await api(A, 'PATCH', '/api/volumes/reorder', { novelId: S.novelId, volumeIds: [] }), 400, 'reorder without ids')
      assertStatus(await api(A, 'PATCH', '/api/volumes/reorder', { novelId: S.novelId, volumeIds: ['not-mine'] }), 400, 'reorder foreign id')
      assertStatus(await api(A, 'DELETE', `/api/volumes/${v2.json.id}`), 200, 'delete')
      S.volumeIds = [v1.json.id]
    })

    await test('AUT-10', 'volume manager UI creates a volume from the chapters page', at(A), async () => {
      if (!S.novelId) skip('no novel')
      await A.goto(`${baseUrl}/en/author/novels/${S.novelId}/chapters`, { waitUntil: 'networkidle' })
      await A.getByRole('button', { name: en.volumeManager.createVolume }).click()
      await A.getByPlaceholder(en.volumeManager.volumeNamePlaceholder).first().fill(`${TAG} Vol UI`)
      await A.getByRole('button', { name: en.volumeManager.save, exact: true }).click()
      await A.getByText(`${TAG} Vol UI`).first().waitFor()
      assertNoPageErrors(A, 'volume manager')
    })

    await test('AUT-11', 'edit novel: synopsis, status, SEO title and audiobook link appear on the public page', {
      ...at(A), covers: ['PAGE /[locale]/author/novels/[id]/edit', 'ACTION updateNovel'],
    }, async () => {
      if (!S.novelId) skip('no novel')
      await A.goto(`${baseUrl}/en/author/novels/${S.novelId}/edit`, { waitUntil: 'networkidle' })
      await A.locator('textarea[name="description"]').fill(`Edited synopsis ${runId}. ${CARD_NAME} appears here.`)
      await A.locator('select[name="status"]').selectOption('COMPLETED')
      await A.getByRole('button', { name: en.author.form.sectionSeo }).click()
      await A.locator('input[name="metaTitle"]').fill(`${TAG} SEO title`)
      // Audiobook link: non-YouTube links are refused, YouTube ones are saved
      await A.locator('input[name="audiobookUrl"]').fill('https://example.com/audio')
      await A.getByRole('button', { name: en.author.form.saveChanges }).click()
      await A.getByText(en.author.form.audiobookUrlInvalid).waitFor({ timeout: 10_000 })
      await A.locator('input[name="audiobookUrl"]').fill('https://www.youtube.com/playlist?list=PLe2eTest')
      await A.getByRole('button', { name: en.author.form.saveChanges }).click()
      await A.waitForURL(/\/author\/dashboard/, { timeout: 30_000 })
      await eventually(async () => {
        const r = await http.req(`/en/novels/${S.novelId}`)
        return r.text.includes(`Edited synopsis ${runId}`) && r.text.includes(`${TAG} SEO title`) && r.text.includes(en.novel.status.COMPLETED) && r.text.includes('https://www.youtube.com/playlist?list=PLe2eTest')
      }, { timeout: 30_000, message: 'edits visible on the public novel page' })
    })

    await test('AUT-12', 'the 18+ switch on the create form is saved with the novel', at(A), async () => {
      needDb()
      await A.goto(`${baseUrl}/en/author/novels/new`, { waitUntil: 'networkidle' })
      await A.locator('input[name="title"]').fill(`${TAG} Adult`)
      await A.locator('textarea[name="description"]').fill('Adult-flag test novel.')
      await A.locator('select[name="sourceLocale"]').selectOption('en')
      await A.locator('label').filter({ hasText: en.author.form.isAdultHint }).locator('div').first().click()
      await A.locator('form button[type="submit"]').click()
      await A.waitForURL(/\/chapters\/new/, { timeout: 30_000 })
      S.adultNovelId = A.url().match(/novels\/([a-z0-9]+)\/chapters/)[1]
      const n = await prisma.novel.findUnique({ where: { id: S.adultNovelId }, select: { isAdult: true } })
      assertEq(n.isAdult, true, 'novel.isAdult after creating with the 18+ switch on')
    })

    await test('AUT-13', 'cards: create, list, update entries, deactivate, validate uploads, delete', {
      ...at(A), covers: ['API POST /api/cards', 'API GET /api/cards', 'API PATCH /api/cards/[id]', 'API DELETE /api/cards/[id]', 'API POST /api/upload/card',
        'PAGE /[locale]/author/novels/[id]/edit/cards'],
    }, async () => {
      if (!S.novelId) skip('no novel')
      const translations = [{ locale: 'en', titles: [CARD_NAME, `${CARD_NAME} alias`], entries: [{ content: 'A test character.', fromChapter: 1 }] }]
      assertStatus(await api(A, 'POST', '/api/cards', { translations }), 400, 'create without novelId')
      const c = await api(A, 'POST', '/api/cards', { novelId: S.novelId, translations })
      assertStatus(c, 200, 'create')
      S.cardId = c.json.id
      const list = await api(A, 'GET', `/api/cards?novelId=${S.novelId}`)
      assertStatus(list, 200, 'list')
      assert(list.json.some?.((x) => x.id === S.cardId) || JSON.stringify(list.json).includes(S.cardId), 'card not listed')
      const p = await api(A, 'PATCH', `/api/cards/${S.cardId}`, {
        translations: [{ locale: 'en', titles: [CARD_NAME], entries: [{ content: 'Updated.', fromChapter: 1 }, { content: 'Second.', fromChapter: 2 }] }],
      })
      assertStatus(p, 200, 'update')
      assertStatus(await api(A, 'POST', '/api/upload/card', null, { form: { file: FAKE_TXT, novelId: S.novelId, cardId: S.cardId } }), 400, 'upload non-image')
      assertStatus(await api(A, 'POST', '/api/upload/card', null, { form: { novelId: S.novelId, cardId: S.cardId } }), 400, 'upload without file')
      if (ctx.capabilities.r2) {
        assertStatus(await api(A, 'POST', '/api/upload/card', null, { form: { file: TINY_PNG, novelId: S.novelId, cardId: S.cardId } }), 200, 'upload PNG')
      }
      // A throwaway card for the delete path.
      const tmp = await api(A, 'POST', '/api/cards', { novelId: S.novelId, translations: [{ locale: 'en', titles: ['tmp'], entries: [] }] })
      assertStatus(await api(A, 'PATCH', `/api/cards/${tmp.json.id}`, { isActive: false }), 200, 'deactivate')
      assertStatus(await api(A, 'DELETE', `/api/cards/${tmp.json.id}`), 200, 'delete')
      assertStatus(await api(A, 'DELETE', `/api/cards/${tmp.json.id}`), 404, 'delete twice')
      await A.goto(`${baseUrl}/en/author/novels/${S.novelId}/edit/cards`, { waitUntil: 'networkidle' })
      await A.getByText(CARD_NAME).first().waitFor()
      assertNoPageErrors(A, 'card manager')
    })

    await test('AUT-14', 'cover upload validates type and size (stores the file when R2 is configured)', {
      ...at(A), covers: ['API POST /api/upload/cover'],
    }, async () => {
      assertStatus(await api(A, 'POST', '/api/upload/cover', null, { form: { file: FAKE_TXT } }), 400, 'non-image')
      assertStatus(await api(A, 'POST', '/api/upload/cover', null, { form: {} }), 400, 'no file')
      if (ctx.capabilities.r2) {
        const r = await api(A, 'POST', '/api/upload/cover', null, { form: { file: TINY_PNG, uploadId: `e2e-${runId}` } })
        assertStatus(r, 200, 'PNG')
        assert(/^https?:\/\//.test(r.json?.url ?? ''), 'no URL returned')
      }
    })

    await test('AUT-15', 'translations: status, validation, manual queue + conflict, stop, retry, publish', {
      ...at(A), covers: ['API GET /api/translations/[novelId]', 'API POST /api/translations/[novelId]', 'API POST /api/translations/[novelId]/publish-all',
        'API POST /api/translations/create', 'API POST /api/translations/stop', 'API POST /api/translations/retry',
        'API POST /api/chapters/[chapterId]/translate-manual', 'API POST /api/novels/[id]/chapters/translate-all-manual',
        'API POST /api/chapters/[chapterId]/translate', 'API POST /api/novels/[id]/chapters/translate-all'],
    }, async () => {
      if (!S.chapterId) skip('no chapters')
      const st = await api(A, 'GET', `/api/translations/${S.novelId}`)
      assertStatus(st, 200, 'status')
      assert(Array.isArray(st.json?.requests), 'requests array')
      assertStatus(await api(A, 'POST', '/api/translations/create', {}), 400, 'create: missing fields')
      assertStatus(await api(A, 'POST', '/api/translations/create', { novelId: S.novelId, targetLocale: 'jp' }), 400, 'create: unsupported locale')
      assertStatus(await api(A, 'POST', '/api/translations/retry', { novelId: S.novelId, targetLocale: 'ko' }), 404, 'retry with no request')
      assertStatus(await api(A, 'POST', `/api/chapters/${S.chapterId}/translate-manual`, {}), 400, 'manual: no locales')
      assertStatus(await api(A, 'POST', `/api/chapters/${S.chapterId}/translate`, {}), 400, 'trigger: no locales')
      assertStatus(await api(A, 'POST', `/api/novels/${S.novelId}/chapters/translate-all`, {}), 400, 'trigger all: no locales')
      assertStatus(await api(A, 'POST', `/api/translations/${S.novelId}`, {}), 400, 'publish: no locale')
      assertStatus(await api(A, 'POST', `/api/translations/${S.novelId}/publish-all`), 200, 'publish-all')

      // Manual queue needs a novel-level translation in the target locale.
      needDb()
      await prisma.novelTranslation.create({ data: { novelId: S.novelId, locale: 'ja', title: `${TAG} JA`, description: 'ja' } })
      const q = await api(A, 'POST', `/api/chapters/${S.chapterId}/translate-manual`, { targetLocales: ['ja', 'zz'] })
      assertStatus(q, 200, 'manual queue')
      assertEq(JSON.stringify(q.json.queued), '["ja"]', 'queued locales')
      const again = await api(A, 'POST', `/api/novels/${S.novelId}/chapters/translate-all-manual`, { targetLocales: ['ja'] })
      assert(JSON.stringify(again.json).includes('ja') && /conflict/i.test(JSON.stringify(again.json)), `expected a conflict for ja, got ${again.text}`)
      assertStatus(await api(A, 'POST', '/api/translations/stop', { novelId: S.novelId, targetLocale: 'ja' }), 200, 'stop')
      const all = await api(A, 'POST', `/api/novels/${S.novelId}/chapters/translate-all-manual`, { targetLocales: ['ja'] })
      assertStatus(all, 200, 'translate-all-manual after stop')
      assertStatus(await api(A, 'POST', `/api/translations/${S.novelId}`, { targetLocale: 'ja' }), 200, 'publish ja')
      if (ctx.capabilities.trigger) {
        // Retry re-queues on Trigger.dev, so it only runs when a key is set.
        const retry = await api(A, 'POST', '/api/translations/retry', { novelId: S.novelId, targetLocale: 'ja' })
        assertStatus(retry, 200, 'retry')
        const c = await api(A, 'POST', '/api/translations/create', { novelId: S.novelId, targetLocale: 'ko' })
        assertStatus(c, [200, 201], 'trigger translation job')
      }
    })

    await test('AUT-16', 'AI helpers (card/volume translate) validate input; translate when ANTHROPIC_API_KEY is set', {
      ...at(A), covers: ['API POST /api/cards/translate', 'API POST /api/volumes/translate'],
    }, async () => {
      if (!S.novelId) skip('no novel')
      assertStatus(await api(A, 'POST', '/api/cards/translate', {}), 400, 'cards: no novelId')
      assertStatus(await api(A, 'POST', '/api/volumes/translate', { novelId: S.novelId }), 400, 'volumes: no title')
      assertStatus(await api(A, 'POST', '/api/volumes/translate', { novelId: S.novelId, title: 'x'.repeat(500), targetLocales: ['ja'] }), 400, 'volumes: too long')
      if (ctx.capabilities.anthropic) {
        const r = await api(A, 'POST', '/api/volumes/translate', { novelId: S.novelId, title: 'The Beginning', sourceLocale: 'en', targetLocales: ['ja'] })
        assertStatus(r, 200, 'volume title translation')
      }
    })

    await test('AUT-17', 'view beacon counts once per browser and credits the author', {}, async () => {
      if (!S.novelId) skip('no novel')
      const first = await http.req(`/api/novels/${S.novelId}/view`, { method: 'POST', headers: { 'x-forwarded-for': `10.9.${Math.floor(Math.random() * 250)}.1` } })
      assertStatus(first, 200, 'first view')
      assert(!first.json?.deduped, 'first view was deduped')
      const cookie = first.headers.get('set-cookie')?.split(';')[0]
      assert(cookie, 'no viewed_ cookie set')
      const second = await http.req(`/api/novels/${S.novelId}/view`, { method: 'POST', headers: { cookie } })
      assertEq(second.json?.deduped, true, 'second view with cookie deduped')
      const pts = await api(A, 'GET', '/api/profile/points?limit=50')
      assert(pts.json.logs.some((l) => l.novelId === S.novelId), 'author got no points log for the view')
    })

    // ── Reader ─────────────────────────────────────────────────────────────
    suite('Reader: favorites, comments, points, permissions')

    await test('RDR-01', 'signed-in header shows My Works / My Comments; header APIs answer', at(R), async () => {
      await R.goto(`${baseUrl}/en`, { waitUntil: 'networkidle' })
      await R.locator(`a[title="${en.nav.myWorks}"]`).first().waitFor()
      assertStatus(await api(R, 'GET', '/api/comments/unread-count'), 200, 'unread-count')
      assertStatus(await api(R, 'GET', '/api/profile/points?limit=1'), 200, 'points')
      assertNoPageErrors(R, 'signed-in home')
    })

    await test('RDR-02', 'skipping onboarding still marks it done but does not verify age', at(R), async () => {
      await R.goto(`${baseUrl}/en/favorites`)
      await R.waitForURL(/\/en\/onboarding/)
      await R.getByRole('button', { name: en.onboarding.skip }).click()
      await R.waitForURL((u) => !u.pathname.includes('/onboarding'))
      assertEq((await api(R, 'GET', '/api/age-status')).json?.verified, false, 'age verified after skip')
      await R.goto(`${baseUrl}/en/favorites`)
      assert(R.url().includes('/en/favorites'), `still redirected: ${R.url()}`)
    })

    await test('RDR-03', 'favorite a novel from its page, list it, reject duplicates, remove it from My Favorites', {
      ...at(R), covers: ['PAGE /[locale]/favorites', 'ACTION removeFavorite'],
    }, async () => {
      if (!S.novelId) skip('no novel')
      await R.goto(`${baseUrl}/en/novels/${S.novelId}`, { waitUntil: 'networkidle' })
      await R.getByRole('button', { name: en.novel.addFavorite }).click()
      await R.getByRole('button', { name: en.novel.favorited }).waitFor()
      assertEq((await api(R, 'GET', `/api/favorites?novelId=${S.novelId}`)).json?.favorited, true, 'favorited')
      assertStatus(await api(R, 'POST', '/api/favorites', { novelId: S.novelId }), 409, 'duplicate favorite')
      assertStatus(await api(R, 'POST', '/api/favorites', {}), 400, 'missing novelId')
      await R.goto(`${baseUrl}/en/favorites`, { waitUntil: 'networkidle' })
      await R.getByText(S.title).first().waitFor()
      await R.getByRole('button', { name: en.favorites.remove }).first().click()
      await eventually(async () => !(await R.getByText(S.title).count()), { message: 'favorite removed from the list' })
      assertEq((await api(R, 'GET', `/api/favorites?novelId=${S.novelId}`)).json?.favorited, false, 'favorited after remove')
      // API path for add + delete as well.
      assertStatus(await api(R, 'POST', '/api/favorites', { novelId: S.novelId }), 200, 'API add')
      assertStatus(await api(R, 'DELETE', '/api/favorites', { novelId: S.novelId }), 200, 'API delete')
    })

    await test('RDR-04', 'post a paragraph comment and a reply in the reader, then delete own comment', at(R), async () => {
      if (!S.chapterId) skip('no chapter')
      await R.goto(`${baseUrl}/en/novels/${S.novelId}/chapters/${S.chapterId}`, { waitUntil: 'networkidle' })
      await R.locator('#para-1').hover()
      await R.locator('#para-1').getByTitle(en.reader.comments.viewComments).click()
      const dialog = R.getByRole('dialog')
      const text = `Reader comment ${runId}`
      await dialog.getByPlaceholder(en.reader.comments.inputPlaceholder).fill(text)
      await dialog.getByRole('button', { name: en.reader.comments.submit }).click()
      await dialog.getByText(text).waitFor()
      const list = await http.req(`/api/comments?chapterId=${S.chapterId}&paragraphIndex=1`)
      const mine = list.json.find((c) => c.content === text)
      assert(mine?.userId === roles.reader.user.id, 'comment not stored with the reader userId')
      assertEq(mine.nickname, null, 'signed-in comment nickname')
      S.readerCommentId = mine.id
      await dialog.getByRole('button', { name: en.reader.comments.reply }).first().click()
      await dialog.locator('textarea').fill(`Reply ${runId}`)
      await dialog.getByRole('button', { name: en.reader.comments.submit }).click()
      await dialog.getByText(`Reply ${runId}`).waitFor()
      // A second top-level comment that the reader deletes again.
      const tmp = await api(R, 'POST', '/api/comments', { chapterId: S.chapterId, paragraphIndex: 2, content: `tmp ${runId}` })
      assertStatus(tmp, 201, 'create tmp')
      assertStatus(await api(R, 'POST', '/api/comments', { chapterId: S.chapterId, paragraphIndex: 2, content: 'x', parentId: 'nope' }), 404, 'unknown parent')
      assertStatus(await api(R, 'DELETE', `/api/comments/${tmp.json.id}`), 200, 'delete own')
      assertStatus(await api(R, 'DELETE', '/api/comments/does-not-exist'), 404, 'delete unknown')
      assertNoPageErrors(R, 'reader comments')
    })

    await test('RDR-05', 'anonymous comment with nickname: stored with IP, IP never returned', { page: () => anon.page }, async () => {
      if (!S.chapterId) skip('no chapter')
      const P = anon.page
      await P.goto(`${baseUrl}/en/novels/${S.novelId}/chapters/${S.chapterId}`, { waitUntil: 'networkidle' })
      await P.locator('#para-0').hover()
      await P.locator('#para-0').getByTitle(en.reader.comments.viewComments).click()
      const dialog = P.getByRole('dialog')
      await dialog.locator('#comment-nickname').fill(`Anon${runId.slice(-4)}`)
      await dialog.getByPlaceholder(en.reader.comments.inputPlaceholder).fill(`Anonymous comment ${runId}`)
      await dialog.getByRole('button', { name: en.reader.comments.submit }).click()
      await dialog.getByText(`Anonymous comment ${runId}`).waitFor()
      const list = await http.req(`/api/comments?chapterId=${S.chapterId}&paragraphIndex=0`)
      assert(!list.text.includes('ipAddress'), 'ipAddress leaked')
      const c = list.json.find((x) => x.content === `Anonymous comment ${runId}`)
      assertEq(c?.nickname, `Anon${runId.slice(-4)}`, 'nickname')
      S.anonCommentId = c.id
      if (prisma) {
        const row = await prisma.comment.findUnique({ where: { id: c.id }, select: { ipAddress: true } })
        assert(row.ipAddress, 'anonymous comment stored without ipAddress (moderation needs it)')
      }
      assertNoPageErrors(P, 'anonymous comment')
    })

    await test('RDR-06', 'reading a chapter credits a point once; profile page shows the balance', {
      ...at(R), covers: ['PAGE /[locale]/profile'],
    }, async () => {
      if (!S.chapterIds) skip('no chapters')
      const ch = S.chapterIds[1]
      const a = await api(R, 'POST', `/api/chapters/${ch}/read`)
      const b = await api(R, 'POST', `/api/chapters/${ch}/read`)
      assertEq(b.json?.awarded, false, 'second read awarded')
      assert(a.json?.awarded === true || a.json?.awarded === false, 'bad read response')
      assertStatus(await api(R, 'POST', '/api/chapters/nonexistent-e2e/read'), 404, 'unknown chapter')
      const p1 = await api(R, 'GET', '/api/profile/points?limit=1&page=1')
      assert(p1.json.points >= 1 && p1.json.logs.length === 1, `points: ${p1.text}`)
      await R.goto(`${baseUrl}/en/profile`, { waitUntil: 'networkidle' })
      await R.getByText(en.profile.currentPoints).first().waitFor()
      assertNoPageErrors(R, 'profile')
    })

    await test('RDR-07', 'My Comments page lists own comments; unread/read APIs work', {
      ...at(R), covers: ['PAGE /[locale]/comments'],
    }, async () => {
      if (!S.readerCommentId) skip('no reader comment')
      assertStatus(await api(R, 'GET', '/api/comments/my?type=bogus'), 400, 'bad type')
      const mine = await api(R, 'GET', '/api/comments/my?type=mine&locale=en')
      assertStatus(mine, 200, 'mine')
      assert(mine.text.includes(S.readerCommentId) || mine.text.includes(`Reader comment ${runId}`), 'own comment missing')
      assertStatus(await api(R, 'GET', '/api/comments/my?type=author&locale=en'), 200, 'author tab')
      assertStatus(await api(R, 'PATCH', '/api/comments/read', { type: 'reply', commentId: S.readerCommentId }), 200, 'mark replies read')
      assertStatus(await api(R, 'PATCH', '/api/comments/read', { type: 'nope' }), 400, 'bad type')
      await R.goto(`${baseUrl}/en/comments`, { waitUntil: 'networkidle' })
      await R.getByRole('button', { name: en.myComments.tabMine }).click()
      await R.getByText(`Reader comment ${runId}`).first().waitFor()
      assertNoPageErrors(R, 'my comments')
    })

    await test('RDR-08', 'user lookup returns public profile fields only', at(R), async () => {
      const u = await api(R, 'GET', `/api/users/${roles.author.user.id}`)
      assertStatus(u, 200)
      assertEq(u.json.firstName, 'E2E Author', 'firstName')
      assert(!/email|phone|privateMetadata/i.test(u.text), `private fields leaked: ${u.text}`)
      assertStatus(await api(R, 'GET', '/api/users/user_doesnotexist'), 404, 'unknown user')
    })

    await test('RDR-09', 'a reader cannot touch the author\'s novel, cards, volumes, translations or admin', at(R), async () => {
      if (!S.novelId) skip('no novel')
      const deny = [
        ['GET', `/api/cards?novelId=${S.novelId}`, undefined, 404], ['POST', '/api/cards', { novelId: S.novelId, translations: [] }, 404],
        ['PATCH', `/api/cards/${S.cardId}`, { isActive: false }, 404], ['DELETE', `/api/cards/${S.cardId}`, undefined, 404],
        ['POST', '/api/volumes', { novelId: S.novelId, translations: {} }, 404], ['PATCH', `/api/volumes/${S.volumeIds?.[0]}`, { translations: {} }, 404],
        ['DELETE', `/api/volumes/${S.volumeIds?.[0]}`, undefined, 404], ['PATCH', '/api/volumes/reorder', { novelId: S.novelId, volumeIds: S.volumeIds }, 404],
        ['GET', `/api/translations/${S.novelId}`, undefined, 404], ['POST', `/api/translations/${S.novelId}`, { targetLocale: 'ja' }, 403],
        ['POST', `/api/translations/${S.novelId}/publish-all`, undefined, 404], ['POST', '/api/translations/stop', { novelId: S.novelId, targetLocale: 'ja' }, 403],
        ['POST', `/api/chapters/${S.chapterId}/translate-manual`, { targetLocales: ['ja'] }, 404],
        ['PATCH', '/api/comments/read', { type: 'author', chapterId: S.chapterId, paragraphIndex: 1 }, 403],
        ['DELETE', `/api/comments/${S.anonCommentId}`, undefined, 403],
        ['GET', '/api/admin/files', undefined, 403], ['PATCH', `/api/admin/novels/${S.novelId}/featured`, { isFeatured: true }, 403],
        ['POST', `/api/admin/novels/${S.novelId}/boost-views`, undefined, 403], ['DELETE', '/api/admin/comments/bulk', { ids: ['x'] }, 403],
      ]
      const bad = []
      for (const [m, p, body, want] of deny) {
        const r = await api(R, m, p, body)
        if (r.status !== want) bad.push(`${m} ${p} → ${r.status} (want ${want})`)
      }
      assert(!bad.length, bad.join('; '))
      await R.goto(`${baseUrl}/en/admin/dashboard`)
      await R.getByText('403').first().waitFor()
      const edit = await R.goto(`${baseUrl}/en/author/novels/${S.novelId}/edit`)
      assert(edit.status() === 404 || !R.url().includes('/edit') || (await R.getByText(S.title).count()) === 0, 'reader can open the author\'s edit page')
    })

    await test('RDR-10', 'adult novel: signed-out reader confirms age on the page, verified author can read', { page: () => anon.page }, async () => {
      if (!S.adultNovelId) skip('no adult novel (AUT-12 failed or no DB)')
      // AUT-12 may have shown the create form ignores the flag; force it so the gate itself is still tested.
      if (prisma) await prisma.novel.update({ where: { id: S.adultNovelId }, data: { isAdult: true } })
      await api(A, 'POST', '/api/revalidate').catch(() => {})
      const P = anon.page
      await P.goto(`${baseUrl}/en/novels/${S.adultNovelId}`)
      await P.getByRole('button', { name: en.ageGate.confirm }).click()
      await P.getByText(en.ageGate.title).waitFor({ state: 'detached', timeout: 20_000 })
      assert(!/onboarding|sign-in/.test(P.url()), 'signed-out reader was sent away to sign in')
      await anon.context.clearCookies({ name: 'age_guest' })
      await A.goto(`${baseUrl}/en/novels/${S.adultNovelId}`, { waitUntil: 'networkidle' })
      assert(A.url().includes(`/novels/${S.adultNovelId}`), `verified author was redirected to ${A.url()}`)
    })

    // ── Author part 2: moderation + deletes ────────────────────────────────
    suite('Author: comment management and deletion')

    await test('AUT-18', 'author sees readers\' comments, marks them read and can delete one on their novel', {
      ...at(A), covers: ['PAGE /[locale]/author/novels/[id]/comments'],
    }, async () => {
      if (!S.anonCommentId) skip('no comments')
      await A.goto(`${baseUrl}/en/author/novels/${S.novelId}/comments`, { waitUntil: 'networkidle' })
      await A.getByText(`Reader comment ${runId}`).first().waitFor()
      const unread = (await api(A, 'GET', '/api/comments/unread-count')).json
      assert(unread && typeof unread.total === 'number', 'unread-count shape')
      assertStatus(await api(A, 'PATCH', '/api/comments/read', { type: 'author', chapterId: S.chapterId, paragraphIndex: 1 }), 200, 'mark read')
      assertStatus(await api(A, 'PATCH', '/api/comments/read', { type: 'author' }), 400, 'mark read without chapter')
      assertStatus(await api(A, 'DELETE', `/api/comments/${S.anonCommentId}`), 200, 'author deletes reader comment')
      assertNoPageErrors(A, 'author comments')
    })

    await test('AUT-19', 'delete a chapter from its edit page', { ...at(A), covers: ['ACTION deleteChapter'] }, async () => {
      if (!S.chapterIds) skip('no chapters')
      const victim = S.chapterIds[2]
      await A.goto(`${baseUrl}/en/author/novels/${S.novelId}/chapters/${victim}/edit`, { waitUntil: 'networkidle' })
      await A.getByRole('button', { name: en.author.deleteChapter }).click() // confirm() auto-accepted
      await A.waitForURL((u) => !u.pathname.includes(victim), { timeout: 30_000 })
      assertStatus(await http.req(`/en/novels/${S.novelId}/chapters/${victim}`), 404, 'deleted chapter page')
    })

    // ── Admin ──────────────────────────────────────────────────────────────
    suite('Admin back office')

    await test('ADM-01', 'every admin page renders for an admin (with comment filters)', {
      ...at(M), covers: ['PAGE /[locale]/admin', 'PAGE /[locale]/admin/dashboard', 'PAGE /[locale]/admin/novels', 'PAGE /[locale]/admin/users',
        'PAGE /[locale]/admin/categories', 'PAGE /[locale]/admin/comments', 'PAGE /[locale]/admin/files'],
    }, async () => {
      for (const p of ['admin', 'admin/dashboard', 'admin/novels', 'admin/users', 'admin/categories', 'admin/comments',
        `admin/comments?novelId=${S.novelId ?? ''}&userType=anonymous&sort=asc&q=E2E`, 'admin/files']) {
        const r = await M.goto(`${baseUrl}/en/${p}`, { waitUntil: 'networkidle' })
        assert(r.status() < 400, `/en/${p} → ${r.status()}`)
        assert(!(await M.getByText('您没有访问此页面的权限').count()), `/en/${p} shows 403 to the admin`)
        assertNoPageErrors(M, p)
      }
    })

    await test('ADM-02', 'categories: invalid slug rejected, create and delete a category', {
      ...at(M), covers: ['ACTION createCategory', 'ACTION deleteCategory'],
    }, async () => {
      const slug = `e2e-${runId}`.toLowerCase()
      await M.goto(`${baseUrl}/en/admin/categories`, { waitUntil: 'networkidle' })
      const input = M.locator('input[placeholder^="slug"]')
      await input.fill('Bad Slug!')
      await M.getByRole('button', { name: '新增' }).click()
      await eventually(async () => (await M.locator('p').filter({ hasText: /slug|error|错误|lowercase/i }).count()) > 0, { message: 'validation error shown' })
      await input.fill(slug)
      await M.getByRole('button', { name: '新增' }).click()
      const row = M.locator('tr, li').filter({ hasText: slug }).last()
      await row.waitFor()
      await row.getByRole('button', { name: '删除' }).click()
      await eventually(async () => !(await M.getByText(slug, { exact: true }).count()), { message: 'category removed' })
    })

    await test('ADM-03', 'novel admin: feature, unpublish/republish, edit stats, boost views', {
      ...at(M), covers: ['ACTION toggleNovelFeatured', 'ACTION toggleNovelPublishStatus', 'ACTION updateNovelStats'],
    }, async () => {
      if (!S.novelId) skip('no novel')
      await M.goto(`${baseUrl}/en/admin/novels`, { waitUntil: 'networkidle' })
      const row = M.locator('tr').filter({ hasText: S.title }).first()
      if (!(await row.count())) skip('test novel not on the first admin page')
      await row.getByRole('button', { name: '设为精选' }).click()
      await row.getByRole('button', { name: '取消精选' }).waitFor()
      await row.getByRole('button', { name: '下架', exact: true }).click()
      await eventually(async () => (await http.req(`/en/novels/${S.novelId}`)).status === 404, { timeout: 30_000, message: 'unpublished novel 404s' })
      await row.getByRole('button', { name: '上架', exact: true }).click()
      await eventually(async () => (await http.req(`/en/novels/${S.novelId}`)).status === 200, { timeout: 30_000, message: 'republished novel 200s' })
      await row.getByRole('button', { name: '编辑数据' }).click()
      const form = M.locator('tr').filter({ has: M.locator('input[type="number"]') }).first()
      await form.locator('input[type="number"]').nth(0).fill('4242')
      await form.locator('input[type="number"]').nth(1).fill('7')
      await form.getByRole('button', { name: '保存' }).click()
      await eventually(async () => (await M.locator('tr').filter({ hasText: S.title }).first().innerText()).includes('4'), { message: 'stats updated' })
      if (prisma) {
        const n = await prisma.novel.findUnique({ where: { id: S.novelId }, select: { viewCount: true, favoriteCount: true, isFeatured: true } })
        assertEq(n.viewCount, 4242, 'viewCount')
        assertEq(n.favoriteCount, 7, 'favoriteCount')
        assertEq(n.isFeatured, true, 'isFeatured')
      }
    })

    await test('ADM-04', 'featured + boost-views APIs validate and apply', at(M), async () => {
      if (!S.novelId) skip('no novel')
      assertStatus(await api(M, 'PATCH', `/api/admin/novels/${S.novelId}/featured`, { isFeatured: 'yes' }), 400, 'bad body')
      assertStatus(await api(M, 'PATCH', `/api/admin/novels/${S.novelId}/featured`, { isFeatured: false }), 200, 'unfeature')
      const b = await api(M, 'POST', `/api/admin/novels/${S.novelId}/boost-views`)
      assertStatus(b, 200, 'boost')
      assertStatus(await api(M, 'POST', '/api/admin/novels/nonexistent-e2e/boost-views'), 404, 'boost unknown')
    })

    await test('ADM-05', 'comment moderation: soft delete, restore, bulk validation, admin deletes any comment', at(M), async () => {
      if (!S.readerCommentId) skip('no comments')
      assertStatus(await api(M, 'PATCH', `/api/admin/comments/${S.readerCommentId}`, { isDeleted: 'x' }), 400, 'bad body')
      assertStatus(await api(M, 'PATCH', `/api/admin/comments/${S.readerCommentId}`, { isDeleted: true }), 200, 'soft delete')
      assertStatus(await api(M, 'PATCH', `/api/admin/comments/${S.readerCommentId}`, { isDeleted: false }), 200, 'restore')
      assertStatus(await api(M, 'DELETE', '/api/admin/comments/bulk', {}), 400, 'bulk without ids')
      const t1 = await api(R, 'POST', '/api/comments', { chapterId: S.chapterId, paragraphIndex: 3, content: `bulk1 ${runId}` })
      const t2 = await api(R, 'POST', '/api/comments', { chapterId: S.chapterId, paragraphIndex: 3, content: `bulk2 ${runId}` })
      const t3 = await api(R, 'POST', '/api/comments', { chapterId: S.chapterId, paragraphIndex: 3, content: `single ${runId}` })
      assertStatus(await api(M, 'DELETE', '/api/admin/comments/bulk', { ids: [t1.json.id, t2.json.id] }), 200, 'bulk delete')
      assertStatus(await api(M, 'DELETE', `/api/admin/comments/${t3.json.id}`, { soft: false }), 200, 'hard delete')
      assertStatus(await api(M, 'DELETE', `/api/comments/${S.readerCommentId}`), 200, 'admin deletes reader comment via public API')
    })

    await test('ADM-06', 'ban and unban a user from the users page', { ...at(M), covers: ['ACTION banUser', 'ACTION unbanUser'] }, async () => {
      await M.goto(`${baseUrl}/en/admin/users`, { waitUntil: 'networkidle' })
      const row = M.locator('tr').filter({ hasText: 'e2e-reader' }).first()
      if (!(await row.count())) skip('reader not on the first users page')
      await row.getByRole('button', { name: '封号' }).click()
      await row.getByRole('button', { name: '解封' }).waitFor()
      assertEq((await getUser(roles.reader.user.id)).banned, true, 'banned in Clerk')
      await row.getByRole('button', { name: '解封' }).click()
      await row.getByRole('button', { name: '封号' }).waitFor()
      assertEq((await getUser(roles.reader.user.id)).banned, false, 'unbanned in Clerk')
    })

    await test('ADM-07', 'file manager API: list, reject bad prefix, upload + delete under e2e/', at(M), async () => {
      assertStatus(await api(M, 'GET', '/api/admin/files?prefix=../etc'), 400, 'bad prefix')
      assertStatus(await api(M, 'DELETE', '/api/admin/files', { keys: [] }), 400, 'delete without keys')
      assertStatus(await api(M, 'POST', '/api/admin/files', null, { form: { prefix: 'e2e/' } }), 400, 'upload without file')
      if (!ctx.capabilities.r2) skip('R2 not configured — list/upload/delete skipped (validation passed)')
      assertStatus(await api(M, 'GET', '/api/admin/files'), 200, 'list root')
      const up = await api(M, 'POST', '/api/admin/files', null, { form: { file: { ...TINY_PNG, name: `${runId}.png` }, prefix: 'e2e/' } })
      assertStatus(up, 200, 'upload')
      assertStatus(await api(M, 'POST', '/api/admin/files', null, { form: { file: { ...TINY_PNG, name: `${runId}.png` }, prefix: 'e2e/' } }), 409, 'duplicate upload')
      const ls = await api(M, 'GET', '/api/admin/files?prefix=e2e/')
      assert(ls.text.includes(`${runId}.png`), 'uploaded file not listed')
      assertStatus(await api(M, 'DELETE', '/api/admin/files', { keys: [`e2e/${runId}.png`] }), 200, 'delete')
    })

    await test('ADM-08', 'clear-all-caches button works', { ...at(M), covers: ['ACTION clearAllCaches'] }, async () => {
      await M.goto(`${baseUrl}/en/admin/dashboard`, { waitUntil: 'networkidle' })
      await M.locator('button[title*="直接改数据库"]').click() // confirm() auto-accepted
      await eventually(async () => !(await M.locator('button[title*="直接改数据库"]').isDisabled()), { message: 'button re-enabled' })
      assertNoPageErrors(M, 'clear cache')
    })

    await test('ADM-09', 'admin deletes a novel from the novel list', { ...at(M), covers: ['ACTION deleteNovelAdmin'] }, async () => {
      if (!S.adultNovelId) skip('no second novel to delete')
      await M.goto(`${baseUrl}/en/admin/novels`, { waitUntil: 'networkidle' })
      const row = M.locator('tr').filter({ hasText: `${TAG} Adult` }).first()
      if (!(await row.count())) skip('novel not on the first admin page')
      await row.getByRole('button', { name: '删除', exact: true }).click()
      await row.getByRole('button', { name: '确认删除' }).click()
      await eventually(async () => (await http.req(`/en/novels/${S.adultNovelId}`)).status === 404, { timeout: 30_000, message: 'deleted novel 404s' })
      S.adultNovelId = null
    })

    // ── Author final: delete the novel ─────────────────────────────────────
    suite('Author: delete novel')
    await test('AUT-20', 'delete the test novel from the dashboard; its pages 404', { ...at(A), covers: ['ACTION deleteNovel'] }, async () => {
      if (!S.novelId) skip('no novel')
      await A.goto(`${baseUrl}/en/author/dashboard`, { waitUntil: 'networkidle' })
      const card = A.locator('li, tr, article, div').filter({ hasText: S.title }).filter({ has: A.getByRole('button', { name: '删除' }) }).last()
      await card.getByRole('button', { name: '删除' }).click()
      await card.getByRole('button', { name: '删除' }).click() // the confirm button inside the form
      await eventually(async () => (await http.req(`/en/novels/${S.novelId}`)).status === 404, { timeout: 30_000, message: 'novel page 404s' })
      S.novelId = null
    })
  } finally {
    // ── Cleanup (always) ───────────────────────────────────────────────────
    suite('Cleanup')
    await test('CLN-01', 'remove everything this run created', {}, async () => {
      if (roles.reader) await unbanUser(roles.reader.user.id).catch(() => {})
      if (prisma) {
        const novels = await prisma.novel.findMany({ where: { title: { startsWith: TAG } }, select: { id: true } })
        await prisma.novel.deleteMany({ where: { id: { in: novels.map((n) => n.id) } } })
        await prisma.category.deleteMany({ where: { slug: { startsWith: 'e2e-' } } })
        const left = await prisma.novel.count({ where: { title: { startsWith: '[E2E]' } } })
        if (left) console.log(`        note: ${left} novels from earlier E2E runs remain (title starts with "[E2E]")`)
      } else if (S.novelId || S.adultNovelId) {
        throw new Error(`left behind novel(s) ${[S.novelId, S.adultNovelId].filter(Boolean).join(', ')} — set DATABASE_URL for automatic cleanup`)
      }
    })
    await prisma?.$disconnect().catch(() => {})
    await anon.context.close().catch(() => {})
    for (const r of Object.values(roles)) await r.context.close().catch(() => {})
  }
}
