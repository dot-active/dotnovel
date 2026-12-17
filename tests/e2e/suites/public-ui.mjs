// Tier 2 — real-browser checks of the public site as a signed-out visitor.
// Read-only: the only side effect is the normal page-view beacon, which the
// server ignores for headless browsers.

import { test, suite, assert, assertEq, skip } from '../lib/harness.mjs'
import { openPage, assertNoPageErrors, eventually } from '../lib/browser.mjs'
import { en } from '../lib/messages.mjs'

const CLERK_MODAL = '.cl-modalContent, .cl-signIn-root, .cl-signUp-root'

export async function publicUi(ctx, browser) {
  suite('Public site in a browser (signed out)')
  const { baseUrl, fixture: f } = ctx
  const { context, page } = await openPage(browser)
  const onPage = { page: () => page }

  try {
    await test('UI-01', 'home page loads without uncaught JS errors and links to the novel list', { ...onPage, covers: ['PAGE /[locale]'] }, async () => {
      await page.goto(`${baseUrl}/en`, { waitUntil: 'networkidle' })
      await page.locator('header.site-header').waitFor()
      assert((await page.locator(`a[href="/en/novels"]`).count()) > 0, 'no link to /en/novels on home')
      for (const name of ['YouTube', 'Instagram', 'X']) {
        assertEq(await page.locator('footer.site-footer').getByRole('link', { name, exact: true }).count(), 1, `${name} link in footer`)
      }
      await page.locator(`a[href="/en/novels"]`).first().click()
      await page.waitForURL(/\/en\/novels/)
      assertNoPageErrors(page, 'home → novels')
    })

    await test('UI-02', 'locale switcher moves to another locale and remembers it', onPage, async () => {
      await page.goto(`${baseUrl}/en/novels`, { waitUntil: 'networkidle' })
      await page.getByRole('button', { name: 'English' }).first().click()
      await page.getByRole('menuitem', { name: '日本語' }).click()
      await page.waitForURL(/\/ja\/novels/)
      assertEq(await page.evaluate(() => localStorage.getItem('preferred-locale')), 'ja', 'preferred-locale')
      assertEq(await page.getAttribute('html', 'lang'), 'ja', '<html lang>')
      assertNoPageErrors(page, 'locale switch')
    })

    await test('UI-03', 'novel list: search, sort and category filters update the URL and results', onPage, async () => {
      await page.goto(`${baseUrl}/en/novels`, { waitUntil: 'networkidle' })
      const search = page.getByRole('textbox', { name: en.home.searchPlaceholder })
      await search.fill('e2e-no-such-novel-xyz')
      await search.press('Enter')
      await page.waitForURL(/q=e2e-no-such-novel-xyz/)
      await page.getByRole('button', { name: en.home.sortViews }).click()
      await page.waitForURL(/sort=views/)
      assert(/q=e2e-no-such-novel-xyz/.test(page.url()), 'sorting dropped the search query')
      await page.goto(`${baseUrl}/en/novels`, { waitUntil: 'networkidle' })
      const firstCat = page.getByRole('button', { name: en.categories.fantasy })
      if (await firstCat.count()) {
        await firstCat.first().click()
        await page.waitForURL(/category=fantasy/)
        await page.getByRole('button', { name: en.home.all, exact: true }).first().click()
        await eventually(() => !/category=/.test(page.url()), { message: 'category cleared' })
      }
      assertNoPageErrors(page, 'filters')
    })

    await test('UI-04', 'novel page: favorite asks signed-out visitors to sign in; Start Reading opens chapter 1', { ...onPage, covers: ['PAGE /[locale]/novels/[id]'] }, async () => {
      if (!f) skip('no fixture novel')
      await page.goto(`${baseUrl}/en/novels/${f.novelId}`, { waitUntil: 'networkidle' })
      await page.getByRole('button', { name: en.novel.addFavorite }).first().click()
      await page.locator(CLERK_MODAL).first().waitFor({ timeout: 15_000 })
      await page.keyboard.press('Escape')
      await page.goto(`${baseUrl}/en/novels/${f.novelId}`, { waitUntil: 'networkidle' })
      await page.getByRole('link', { name: en.novel.startReading }).first().click()
      await page.waitForURL(/\/chapters\//)
      await page.locator('#para-0').waitFor()
      assertNoPageErrors(page, 'novel page')
    })

    await test('UI-05', 'reader: font size + theme settings, prev/next and contents navigation', { ...onPage, covers: ['PAGE /[locale]/novels/[id]/chapters/[chapterId]'] }, async () => {
      if (!f) skip('no fixture chapter')
      await page.goto(`${baseUrl}/en/novels/${f.novelId}/chapters/${f.chapterId}`, { waitUntil: 'networkidle' })
      const before = await page.locator('#para-0').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
      await page.getByRole('button', { name: en.reader.settingsAria }).click()
      await page.getByRole('button', { name: en.reader.sizeXl, exact: true }).click()
      await page.getByRole('button', { name: en.reader.themeDark }).click()
      await eventually(async () => (await page.locator('[data-theme="dark"]').count()) > 0, { message: 'dark theme' })
      const after = await page.locator('#para-0').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
      assert(after > before, `font size did not grow (${before} → ${after})`)
      await page.mouse.click(20, 450) // click the backdrop to close the settings panel
      // Bottom nav: prev/next links point at other chapters of this novel.
      const navLinks = page.locator(`nav a[href*="/novels/${f.novelId}/chapters/"]:not([href$="${f.chapterId}"]):visible`)
      if (await navLinks.count()) {
        const href = await navLinks.last().getAttribute('href')
        await navLinks.last().click()
        await page.waitForURL((u) => u.pathname === href)
        await page.locator('#para-0').waitFor()
      }
      await page.getByRole('link', { name: en.reader.catalog }).first().click()
      await page.waitForURL(new RegExp(`/novels/${f.novelId}$`))
      assertNoPageErrors(page, 'reader')
    })

    await test('UI-06', 'reader: paragraph comment dialog opens, shows comments, closes', onPage, async () => {
      if (!f) skip('no fixture chapter')
      await page.goto(`${baseUrl}/en/novels/${f.novelId}/chapters/${f.chapterId}`, { waitUntil: 'networkidle' })
      await page.locator('#para-0').hover()
      await page.locator('#para-0').getByTitle(en.reader.comments.viewComments).click()
      const dialog = page.getByRole('dialog', { name: en.reader.comments.title })
      await dialog.waitFor()
      await eventually(async () => !(await dialog.getByText(en.reader.comments.loading).count()), { message: 'comments loaded' })
      await dialog.getByRole('button', { name: en.reader.comments.close }).click()
      await dialog.waitFor({ state: 'detached' })
      assertNoPageErrors(page, 'comments dialog')
    })

    await test('UI-07', 'card gallery, about and terms render in the browser without errors', onPage, async () => {
      for (const p of ['/en/cards', '/en/about', '/en/terms']) {
        await page.goto(baseUrl + p, { waitUntil: 'networkidle' })
        await page.locator('main, h1').first().waitFor()
        assertNoPageErrors(page, p)
      }
    })

    await test('UI-08', 'header Sign In / Sign Up open the Clerk modal; sign-in page shows the form', onPage, async () => {
      await page.goto(`${baseUrl}/en`, { waitUntil: 'networkidle' })
      await page.locator('.topnav-desktop-auth').getByRole('button', { name: en.nav.signIn }).click()
      await page.locator(CLERK_MODAL).first().waitFor({ timeout: 15_000 })
      await page.keyboard.press('Escape')
      await page.goto(`${baseUrl}/en/sign-in`, { waitUntil: 'networkidle' })
      await page.locator('input[name="identifier"], input[type="email"]').first().waitFor({ timeout: 15_000 })
      assertNoPageErrors(page, 'sign-in')
    })
  } finally {
    await context.close()
  }

  // Mobile layout uses a separate drawer navigation.
  const mobile = await openPage(browser, { device: ctx.devices?.['iPhone 13'] })
  try {
    await test('UI-09', 'mobile: hamburger opens the drawer and its links navigate', { page: () => mobile.page }, async () => {
      const p = mobile.page
      await p.goto(`${baseUrl}/en`, { waitUntil: 'networkidle' })
      await p.getByRole('button', { name: 'Open menu' }).click()
      await p.locator('.mobile-drawer').waitFor()
      await p.locator('.mobile-drawer').getByRole('link', { name: en.nav.novels }).click()
      await p.waitForURL(/\/en\/novels/)
      await p.locator('.mobile-drawer').waitFor({ state: 'detached' })
      assertNoPageErrors(p, 'mobile drawer')
    })
  } finally {
    await mobile.context.close()
  }
}
