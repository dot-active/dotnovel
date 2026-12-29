import { NextRequest, NextResponse } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { invalidateNovel, invalidatePublicContent } from '@/lib/publicData'

// Lets processes outside the Next app (the Trigger.dev translation tasks and
// scripts/manualTranslate.ts) flush the public-page cache after they write to
// the database, so the long cache TTL does not delay new translations.
// Body (optional): { "novelIds": ["..."] } expires just those novels' pages and
// the lists; without it the whole site is expired.
// Auth: `Authorization: Bearer <REVALIDATE_SECRET>`.

function isAuthorized(req: NextRequest): boolean {
  const secret = process.env.REVALIDATE_SECRET
  if (!secret) return false
  const header = req.headers.get('authorization') ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  const a = Buffer.from(token)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function POST(req: NextRequest) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const body = await req.json().catch(() => null)
  const novelIds = body?.novelIds
  if (novelIds === undefined) {
    invalidatePublicContent()
  } else if (Array.isArray(novelIds) && novelIds.every((id) => typeof id === 'string' && id)) {
    novelIds.forEach(invalidateNovel)
  } else {
    return NextResponse.json({ error: 'novelIds must be an array of ids' }, { status: 400 })
  }
  return NextResponse.json({ revalidated: true })
}
