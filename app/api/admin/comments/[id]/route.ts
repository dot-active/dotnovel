import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthRole } from '@/lib/auth'
import { invalidateCommentCounts } from '@/lib/publicData'

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const { userId, isAdmin } = await getAuthRole()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isAdmin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await req.json().catch(() => ({}))
  const soft = body.soft !== false
  const comment = await prisma.comment.findUnique({
    where: { id: params.id },
    select: { chapterId: true, chapter: { select: { novelId: true } } },
  })

  if (soft) {
    await prisma.comment.update({
      where: { id: params.id },
      data: { isDeleted: true },
    })
  } else {
    await prisma.comment.delete({ where: { id: params.id } })
  }

  if (comment) {
    invalidateCommentCounts({ novelId: comment.chapter.novelId, chapterId: comment.chapterId })
  }
  return NextResponse.json({ success: true })
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const { userId, isAdmin } = await getAuthRole()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isAdmin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await req.json()
  if (typeof body.isDeleted !== 'boolean') {
    return NextResponse.json({ error: 'isDeleted must be boolean' }, { status: 400 })
  }

  const comment = await prisma.comment.update({
    where: { id: params.id },
    data: { isDeleted: body.isDeleted },
    include: { chapter: { select: { novelId: true } } },
  })

  const { chapter, ...rest } = comment
  invalidateCommentCounts({ novelId: chapter.novelId, chapterId: rest.chapterId })
  return NextResponse.json(rest)
}
