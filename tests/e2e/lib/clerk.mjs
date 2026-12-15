// Clerk Backend API helpers for the authenticated suites. Uses CLERK_SECRET_KEY
// directly (no extra npm dependency). Refuses to touch a production instance
// (sk_live_) unless E2E_ALLOW_LIVE_CLERK=1, because these helpers create users,
// rewrite their metadata and ban/unban them.

const API = 'https://api.clerk.com/v1'

function key() {
  const k = process.env.CLERK_SECRET_KEY
  if (!k) throw new Error('CLERK_SECRET_KEY is not set')
  if (k.startsWith('sk_live_') && process.env.E2E_ALLOW_LIVE_CLERK !== '1') {
    throw new Error('CLERK_SECRET_KEY is a production key (sk_live_). Use a development instance key (sk_test_) or set E2E_ALLOW_LIVE_CLERK=1 if you really mean it.')
  }
  return k
}

async function clerk(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { authorization: `Bearer ${key()}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  })
  const text = await res.text()
  let json
  try {
    json = JSON.parse(text)
  } catch {}
  if (!res.ok) throw new Error(`Clerk ${method} ${path} → ${res.status}: ${text.slice(0, 300)}`)
  return json
}

/** Find a user by email or create it; then force its public metadata. */
export async function ensureUser({ email, firstName, publicMetadata }) {
  const found = await clerk('GET', `/users?email_address=${encodeURIComponent(email)}`)
  let user = found?.[0]
  if (!user) {
    user = await clerk('POST', '/users', {
      email_address: [email],
      first_name: firstName,
      skip_password_requirement: true,
      public_metadata: publicMetadata,
    })
  } else {
    user = await clerk('PATCH', `/users/${user.id}`, { public_metadata: publicMetadata, first_name: firstName })
    if (user.banned) await clerk('POST', `/users/${user.id}/unban`)
  }
  return { id: user.id, email, firstName }
}

export async function getUser(id) {
  return clerk('GET', `/users/${id}`)
}

export async function unbanUser(id) {
  return clerk('POST', `/users/${id}/unban`)
}

export async function signInToken(userId) {
  const r = await clerk('POST', '/sign_in_tokens', { user_id: userId, expires_in_seconds: 600 })
  return r.token
}

/**
 * Signs a Playwright page in as `userId` using a one-time sign-in token, via the
 * same clerk-js API the <SignIn/> component uses (strategy "ticket").
 */
export async function signInPage(page, baseUrl, userId) {
  const ticket = await signInToken(userId)
  await page.goto(`${baseUrl}/en`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.Clerk?.loaded, null, { timeout: 30_000 })
  await page.evaluate(async (t) => {
    if (window.Clerk.user) await window.Clerk.signOut()
    const si = await window.Clerk.client.signIn.create({ strategy: 'ticket', ticket: t })
    await window.Clerk.setActive({ session: si.createdSessionId })
  }, ticket)
  await page.waitForFunction(() => !!window.Clerk?.user, null, { timeout: 15_000 })
}
