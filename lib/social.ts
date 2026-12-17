// Official channels and per-novel audiobook links. Edit this file to add more.

export const SOCIAL_LINKS = [
  { id: 'youtube', label: 'YouTube', url: 'https://www.youtube.com/@novelphere' },
  { id: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/novelphere' },
  { id: 'x', label: 'X', url: 'https://x.com/Novelphere' },
] as const

export type SocialId = (typeof SOCIAL_LINKS)[number]['id']

// Novel id → audiobook URL. Link chapter 1 inside the playlist so listeners
// start at the beginning. Novels not listed here show no "listen" button.
const AUDIOBOOKS: Record<string, string> = {
  // 《被活埋的种子》
  cmreyuilw0000bbcop0noy97m: 'https://www.youtube.com/watch?v=nP5riEC18qM&list=PLOC_33im1Kl8',
}

export function getAudiobookUrl(novelId: string): string | undefined {
  return AUDIOBOOKS[novelId]
}
