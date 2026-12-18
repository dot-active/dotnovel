// Audiobook links: only YouTube videos and playlists are accepted.
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be'])

/**
 * Returns a clean https YouTube URL, null for empty input, or throws for
 * anything that is not a YouTube video or playlist link.
 */
export function normalizeYouTubeUrl(raw: string): string | null {
  const s = raw.trim()
  if (!s) return null
  let u: URL
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`)
  } catch {
    throw new Error('INVALID_YOUTUBE_URL')
  }
  const host = u.hostname.toLowerCase()
  if (!HOSTS.has(host)) throw new Error('INVALID_YOUTUBE_URL')
  const v = u.searchParams.get('v')
  const list = u.searchParams.get('list')
  const ok =
    (host === 'youtu.be' && /^\/[\w-]{6,}$/.test(u.pathname)) ||
    (u.pathname === '/watch' && !!v) ||
    (u.pathname === '/playlist' && !!list) ||
    /^\/(shorts|live)\/[\w-]{6,}$/.test(u.pathname)
  if (!ok) throw new Error('INVALID_YOUTUBE_URL')
  u.protocol = 'https:'
  u.hash = ''
  return u.toString()
}
