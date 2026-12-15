---
name: test-site
description: Test every feature of the NovelPhere site (dotnovel) end to end — public pages, i18n, middleware, every API route, reader/author/admin flows — and report what is broken. Use when asked to test the whole site, run a full regression, check "all features", 全站测试 / 测试全部功能 / 回归测试, or verify a deploy. Also use after adding a page, API route or server action, to add its test.
---

# Full-site test (dotnovel / NovelPhere)

The suite lives in `tests/e2e/`. It is plain Node + Playwright (no test framework):

| File | What it does |
|---|---|
| `tests/e2e/run.mjs` | Runner. Discovers a fixture novel, runs suites, writes `tests/e2e/artifacts/report.md` + `report.json` + `<ID>.png` per failure |
| `tests/e2e/coverage.mjs` | Builds the feature inventory from the source (every `page.tsx`, every exported HTTP method in `app/api/**/route.ts`, every server action, the middleware behaviours) and fails if any feature has no test |
| `suites/public-http.mjs` | `PUB-*` HTTP checks: all locales, list filters, sitemap/robots, bot block, probe 404s, auth gates on all session-only APIs, validation, SEO, link crawl |
| `suites/public-ui.mjs` | `UI-*` browser checks as a signed-out visitor: navigation, locale switcher, filters, favorite→sign-in, reader settings/nav, comment dialog, Clerk modals, mobile drawer |
| `suites/flows.mjs` | `SET/AUT/RDR/ADM/CLN-*` signed-in flows for **author** (onboarding, create novel, chapters, volumes, cards, uploads, translations, delete), **reader** (favorites, comments, points, permissions, adult gate) and **admin** (all pages, categories, novel moderation, comments, ban/unban, files, cache). Writes data, then cleans up |

## Step 1 — choose the mode

- **Read-only** (default, `npm run test:e2e`): safe against production or any URL. Runs `PUB-*` and `UI-*`.
- **Full** (`npm run test:e2e:full`): everything. It creates users, novels, comments and categories, and it bans and unbans a user. Run it **only** against a local server (or a disposable preview with `E2E_ALLOW_REMOTE_WRITES=1`) that is backed by:
  - a **test database**: a Neon branch of the production project (Neon MCP `create_branch`, then `get_connection_string`), never the production branch;
  - a **Clerk development instance** (`sk_test_…`). The runner refuses `sk_live_` keys.

If the user says "test everything" and the full-mode prerequisites are missing, run read-only first. Then tell the user exactly which variables are missing, rather than skipping in silence.

## Step 2 — prepare

```bash
npm install                      # once
node tests/e2e/coverage.mjs      # must print "missing: 0" (see Step 5 if not)
```

Playwright: `import('playwright')` must work. In Claude cloud containers it is pre-installed globally, and the runner finds it. On a laptop, run `npm i -D playwright && npx playwright install chromium`.

### Full mode only: start the app against the test DB

```bash
# .env.local (gitignored): point at the Neon *branch* + Clerk *dev* keys
DATABASE_URL=…branch…  DIRECT_URL=…branch…
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_…  CLERK_SECRET_KEY=sk_test_…
REVALIDATE_SECRET=any-local-value
# optional, enables more checks (otherwise SKIP): R2_*, ANTHROPIC_API_KEY, TRIGGER_SECRET_KEY

npx prisma migrate deploy        # schema on the branch
npm run build && npm start &     # production build; dev mode also works but is slower
```

Wait until `curl -s -o /dev/null -w '%{http_code}' localhost:3000/en` returns 200.

## Step 3 — run

```bash
BASE_URL=https://www.novelphere.com npm run test:e2e        # read-only vs production
npm run test:e2e:full                                       # full vs localhost:3000 (env from your shell)
node tests/e2e/run.mjs --only=RDR-0                         # rerun a subset (regex on id/title)
node tests/e2e/run.mjs --suites=http                        # http | ui | reader,author,admin (full)
E2E_HEADED=1 node tests/e2e/run.mjs --only=UI-05            # watch it
```

The runner process needs the same `CLERK_SECRET_KEY` and `DATABASE_URL` as the app: export them, or run with `node --env-file=.env.local tests/e2e/run.mjs --mode=full`.

## Step 4 — triage and report

Read `tests/e2e/artifacts/report.md`. Open the screenshot for each UI failure. For each FAIL decide:

1. **Site bug.** Find the cause in the code (file:line) and report it to the user with the failing request or URL as reproduction. Do not "fix" the test to make a real bug pass.
2. **Test bug.** Typical causes are a changed selector, copy that moved out of `messages/*.json`, or a timing issue. Fix the test and rerun that ID with `--only`.
3. **Environment.** Examples: a missing key, a host the network blocks (analytics, `img.clerk.com`), or production edge behaviour such as Vercel's firewall answering 403. Adjust the expectation only when the behaviour is acceptable, and say so in a code comment.

Report to the user in their language. Give a pass/fail/skip count, a list of real bugs with severity and location, the checks that were skipped and why, and what full mode would add if only read-only was run.

**Always clean up.** `CLN-01` removes data tagged `[E2E] <runId>` and `e2e-*` categories. It unbans the reader in Clerk. If the run crashed before it, rerun `--only=CLN` with `DATABASE_URL` set. If you created a Neon branch, delete it only when the user agrees.

## Step 5 — keep it "all features"

`coverage.mjs` is the contract. When it lists `MISSING`, write a test for that feature in the matching suite:

- Public, read-only behaviour → `public-http.mjs` or `public-ui.mjs`.
- Needs a session or writes data → `flows.mjs`, in the right role section.

Each test declares what it exercises, e.g. `covers: ['API POST /api/foo', 'PAGE /[locale]/bar', 'ACTION doThing']`. Conventions:

- Use `test(id, title, { covers, requires, page }, fn)`. `requires: ['r2' | 'anthropic' | 'trigger' | 'clerk']` turns into SKIP with a reason when the capability is missing.
- UI text comes from `messages/en.json` (`import { en } from '../lib/messages.mjs'`). Admin pages are hard-coded Chinese, so match those strings literally.
- Call signed-in APIs with `api(page, method, path, body)` from `lib/browser.mjs`. It runs `fetch` inside the page, so the Clerk session is used and refreshed.
- Tag created data with `TAG`/`runId`, so cleanup finds it.
- `STALE` means a test names a feature that no longer exists. Remove or rename it.
