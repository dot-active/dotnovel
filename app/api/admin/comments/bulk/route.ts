import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthRole } from '@/lib/auth'
import { invalidateCommentCounts } from '@/lib/publicData'

export async function DELETE(req: NextRequest) {
  const { userId, isAdmin } = await getAuthRole()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isAdmin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await req.json()
  const { ids, soft } = body
  if (!Array.isArray(ids) || ids.length === 0) {
    return NextResponse.json({ error: 'ids required' }, { status: 400 })
  }

  const chapters = await prisma.chapter.findMany({
    where: { comments: { some: { id: { in: ids } } } },
    select: { id: true, novelId: true },
  })

  if (soft !== false) {
    await prisma.comment.updateMany({
      where: { id: { in: ids } },
      data: { isDeleted: true },
    })
  } else {
    await prisma.comment.deleteMany({
      where: { id: { in: ids } },
    })
  }

  for (const c of chapters) invalidateCommentCounts({ novelId: c.novelId, chapterId: c.id })
  return NextResponse.json({ success: true, count: ids.length })
}
