import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

// Lets the client-side AdultGate read the httpOnly age_verified cookie.
// No database access; always dynamic and never cached.
export const dynamic = 'force-dynamic'

export function GET() {
  const verified = cookies().get('age_verified')?.value === '1'
  return NextResponse.json({ verified }, { headers: { 'Cache-Control': 'private, no-store' } })
}
