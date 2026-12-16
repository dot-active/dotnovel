import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

// Lets the client-side AdultGate read and set the httpOnly age cookies.
// No database access; always dynamic and never cached.
export const dynamic = 'force-dynamic'

const noStore = { headers: { 'Cache-Control': 'private, no-store' } }

// age_verified: confirmed by a signed-in member in onboarding.
// age_guest: confirmed on the page without an account. Kept separate so that
// registering later still goes through onboarding (and its sign_up event).
const GUEST_MAX_AGE = 60 * 60 * 24 * 30

export function GET() {
  const jar = cookies()
  const verified = jar.get('age_verified')?.value === '1' || jar.get('age_guest')?.value === '1'
  return NextResponse.json({ verified }, noStore)
}

export function POST() {
  cookies().set('age_guest', '1', {
    maxAge: GUEST_MAX_AGE,
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  })
  return NextResponse.json({ verified: true }, noStore)
}
