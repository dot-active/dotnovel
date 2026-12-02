import { auth } from '@clerk/nextjs/server'
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { invalidateNovelPages } from '@/lib/publicData'

// Favorite state for the signed-in user; the novel page is static, so the
// FavoriteButton asks for it from the browser.
export async function GET(req: Request) {
  const { userId } = await auth()
  if (!userId) return NextResponse.json({ favorited: false })

  const novelId = new URL(req.url).searchParams.get('novelId')
  if (!novelId) return NextResponse.json({ error: 'novelId required' }, { status: 400 })

  const favorite = await prisma.favorite.findUnique({
    where: { userId_novelId: { userId, novelId } },
    select: { userId: true },
  })
  return NextResponse.json(
    { favorited: favorite !== null },
    { headers: { 'Cache-Control': 'private, no-store' } }
  )
}

export async function POST(req: Request) {
  const { userId } = await auth()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { novelId } = await req.json()
  if (!novelId) return NextResponse.json({ error: 'novelId required' }, { status: 400 })

  try {
    const [favorite] = await prisma.$transaction([
      prisma.favorite.create({ data: { userId, novelId } }),
      prisma.novel.update({
        where: { id: novelId },
        data: { favoriteCount: { increment: 1 } },
      }),
    ])
    invalidateNovelPages(novelId)
    return NextResponse.json(favorite)
  } catch {
    return NextResponse.json({ error: 'Already favorited' }, { status: 409 })
  }
}

export async function DELETE(req: Request) {
  const { userId } = await auth()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { novelId } = await req.json()
  if (!novelId) return NextResponse.json({ error: 'novelId required' }, { status: 400 })

  const deleted = await prisma.favorite.deleteMany({ where: { userId, novelId } })

  if (deleted.count > 0) {
    await prisma.novel.update({
      where: { id: novelId },
      data: { favoriteCount: { decrement: 1 } },
    })
    invalidateNovelPages(novelId)
  }

  return NextResponse.json({ success: true })
}
