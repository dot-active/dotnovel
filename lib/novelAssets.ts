import { DeleteObjectsCommand, ListObjectsV2Command } from '@aws-sdk/client-s3'
import { prisma } from '@/lib/prisma'
import { r2, R2_BUCKET, r2PublicUrl } from '@/lib/r2'

/** R2 object key for a public URL in our bucket, or null for any other URL. */
function keyFromUrl(url: string | null | undefined): string | null {
  const base = process.env.R2_PUBLIC_URL
  if (!url || !base) return null
  const prefix = `${base.replace(/\/+$/, '')}/`
  return url.startsWith(prefix) ? decodeURIComponent(url.slice(prefix.length)) : null
}

async function listKeys(prefix: string): Promise<string[]> {
  const keys: string[] = []
  let token: string | undefined
  do {
    const res = await r2.send(
      new ListObjectsV2Command({ Bucket: R2_BUCKET, Prefix: prefix, ContinuationToken: token })
    )
    for (const o of res.Contents ?? []) if (o.Key) keys.push(o.Key)
    token = res.IsTruncated ? res.NextContinuationToken : undefined
  } while (token)
  return keys
}

/**
 * Gather the R2 images that belong to a novel: its cover, its cards' images
 * and everything under cards/<novelId>/. Call before deleting the novel —
 * the card rows cascade away with it.
 */
export async function collectNovelImageKeys(novelId: string): Promise<string[]> {
  const novel = await prisma.novel.findUnique({
    where: { id: novelId },
    select: { coverUrl: true, cards: { select: { imageUrl: true } } },
  })
  if (!novel) return []

  const keys = new Set<string>()
  const cover = keyFromUrl(novel.coverUrl)
  if (cover) keys.add(cover)
  for (const c of novel.cards) {
    const k = keyFromUrl(c.imageUrl)
    if (k) keys.add(k)
  }
  try {
    for (const k of await listKeys(`cards/${novelId}/`)) keys.add(k)
  } catch (err) {
    console.error('[novelAssets] list failed', novelId, err)
  }
  return Array.from(keys)
}

/**
 * Delete the given R2 objects, skipping any still referenced by another novel's
 * cover or a card. Never throws: the DB delete has already happened, so a
 * storage failure only leaves an orphaned file behind.
 */
export async function deleteImagesIfUnused(keys: string[]): Promise<void> {
  if (keys.length === 0) return
  try {
    const urls = keys.map(r2PublicUrl)
    const [novels, cards] = await Promise.all([
      prisma.novel.findMany({ where: { coverUrl: { in: urls } }, select: { coverUrl: true } }),
      prisma.novelCard.findMany({ where: { imageUrl: { in: urls } }, select: { imageUrl: true } }),
    ])
    const stillUsed = new Set([...novels.map((n) => n.coverUrl), ...cards.map((c) => c.imageUrl)])
    const doomed = keys.filter((k) => !stillUsed.has(r2PublicUrl(k)))

    for (let i = 0; i < doomed.length; i += 1000) {
      const res = await r2.send(
        new DeleteObjectsCommand({
          Bucket: R2_BUCKET,
          Delete: { Objects: doomed.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true },
        })
      )
      if (res.Errors?.length) console.error('[novelAssets] delete errors', res.Errors)
    }
  } catch (err) {
    console.error('[novelAssets] delete failed', err)
  }
}
