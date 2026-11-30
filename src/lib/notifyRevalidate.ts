// Tells the deployed site to flush its public-page cache. Used by code that
// writes to the database outside the Next app (Trigger.dev tasks, the manual
// translation script). Needs REVALIDATE_SECRET and NEXT_PUBLIC_APP_URL (the
// site's origin); without them it does nothing, and new content then shows up
// once the cache TTL in lib/publicData.ts expires. Never throws.
export async function notifyRevalidate(): Promise<void> {
  const secret = process.env.REVALIDATE_SECRET
  const base = process.env.NEXT_PUBLIC_APP_URL
  if (!secret || !base) {
    console.warn('[revalidate] REVALIDATE_SECRET / NEXT_PUBLIC_APP_URL 未配置，跳过缓存刷新')
    return
  }
  try {
    const res = await fetch(`${base.replace(/\/$/, '')}/api/revalidate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) console.warn(`[revalidate] 站点返回 ${res.status}`)
  } catch (err) {
    console.warn(`[revalidate] 请求失败：${err instanceof Error ? err.message : err}`)
  }
}
