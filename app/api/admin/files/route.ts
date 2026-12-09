import { NextRequest, NextResponse } from 'next/server'
import {
  DeleteObjectsCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from '@aws-sdk/client-s3'
import { getAuthRole } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { r2, R2_BUCKET, r2PublicUrl } from '@/lib/r2'

// Vercel serverless functions cap request bodies at ~4.5 MB.
const MAX_SIZE = 4 * 1024 * 1024

async function guard() {
  const { userId, isAdmin } = await getAuthRole()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (!isAdmin) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return null
}

// A prefix is '' (bucket root) or a '/'-terminated path without '..' segments.
function normalizePrefix(raw: string | null): string | null {
  const p = (raw ?? '').trim().replace(/^\/+/, '')
  if (!p) return ''
  if (p.split('/').some((seg) => seg === '..' || seg === '.')) return null
  return p.endsWith('/') ? p : `${p}/`
}

function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  return base.replace(/[^\w.\-一-鿿]+/g, '_').replace(/^\.+/, '').slice(0, 200)
}

// Which DB records point at these URLs — shown in the UI so an admin doesn't
// delete a cover that a novel still uses.
async function findUsages(urls: string[]) {
  if (urls.length === 0) return new Map<string, string[]>()
  const [novels, cards] = await Promise.all([
    prisma.novel.findMany({
      where: { coverUrl: { in: urls } },
      select: { id: true, coverUrl: true },
    }),
    prisma.novelCard.findMany({
      where: { imageUrl: { in: urls } },
      select: { id: true, novelId: true, imageUrl: true },
    }),
  ])
  const map = new Map<string, string[]>()
  const add = (url: string | null, label: string) => {
    if (!url) return
    map.set(url, [...(map.get(url) ?? []), label])
  }
  novels.forEach((n) => add(n.coverUrl, `novel:${n.id}`))
  cards.forEach((c) => add(c.imageUrl, `card:${c.novelId}/${c.id}`))
  return map
}

export async function GET(req: NextRequest) {
  const denied = await guard()
  if (denied) return denied

  const prefix = normalizePrefix(req.nextUrl.searchParams.get('prefix'))
  if (prefix === null) return NextResponse.json({ error: 'Invalid prefix' }, { status: 400 })
  const cursor = req.nextUrl.searchParams.get('cursor') || undefined

  const res = await r2.send(
    new ListObjectsV2Command({
      Bucket: R2_BUCKET,
      Prefix: prefix,
      Delimiter: '/',
      MaxKeys: 200,
      ContinuationToken: cursor,
    })
  )

  const objects = (res.Contents ?? []).filter((o) => o.Key && o.Key !== prefix)
  const urls = objects.map((o) => r2PublicUrl(o.Key!))
  const usages = await findUsages(urls)

  return NextResponse.json({
    prefix,
    folders: (res.CommonPrefixes ?? []).map((p) => p.Prefix!).filter(Boolean),
    files: objects.map((o) => {
      const url = r2PublicUrl(o.Key!)
      return {
        key: o.Key!,
        name: o.Key!.slice(prefix.length),
        size: o.Size ?? 0,
        lastModified: o.LastModified?.toISOString() ?? null,
        url,
        usedBy: usages.get(url) ?? [],
      }
    }),
    nextCursor: res.IsTruncated ? res.NextContinuationToken ?? null : null,
  })
}

export async function POST(req: NextRequest) {
  const denied = await guard()
  if (denied) return denied

  const formData = await req.formData()
  const file = formData.get('file') as File | null
  const prefix = normalizePrefix(formData.get('prefix') as string | null)
  const overwrite = formData.get('overwrite') === '1'

  if (!file) return NextResponse.json({ error: '没有选择文件' }, { status: 400 })
  if (prefix === null) return NextResponse.json({ error: '目录无效' }, { status: 400 })
  if (file.size > MAX_SIZE)
    return NextResponse.json({ error: '文件超过 4 MB 限制' }, { status: 400 })

  const name = sanitizeFileName((formData.get('name') as string | null) || file.name)
  if (!name) return NextResponse.json({ error: '文件名无效' }, { status: 400 })
  const key = `${prefix}${name}`

  if (!overwrite) {
    const exists = await r2
      .send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key }))
      .then(() => true)
      .catch(() => false)
    if (exists) return NextResponse.json({ error: `文件已存在：${key}`, exists: true }, { status: 409 })
  }

  await r2.send(
    new PutObjectCommand({
      Bucket: R2_BUCKET,
      Key: key,
      Body: Buffer.from(await file.arrayBuffer()),
      ContentType: file.type || 'application/octet-stream',
    })
  )

  return NextResponse.json({ key, url: r2PublicUrl(key) })
}

export async function DELETE(req: NextRequest) {
  const denied = await guard()
  if (denied) return denied

  const body = await req.json().catch(() => ({}))
  const keys: unknown = body.keys
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > 1000 || !keys.every((k) => typeof k === 'string' && k))
    return NextResponse.json({ error: 'keys must be a non-empty string array' }, { status: 400 })

  const res = await r2.send(
    new DeleteObjectsCommand({
      Bucket: R2_BUCKET,
      Delete: { Objects: (keys as string[]).map((Key) => ({ Key })), Quiet: true },
    })
  )

  const errors = (res.Errors ?? []).map((e) => ({ key: e.Key, message: e.Message }))
  return NextResponse.json({ deleted: keys.length - errors.length, errors }, { status: errors.length ? 207 : 200 })
}
