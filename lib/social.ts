// Official channels. Per-novel audiobook links are set on the novel's edit page.

export const SOCIAL_LINKS = [
  { id: 'youtube', label: 'YouTube', url: 'https://www.youtube.com/@novelphere' },
  { id: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/novelphere' },
  { id: 'x', label: 'X', url: 'https://x.com/Novelphere' },
] as const

export type SocialId = (typeof SOCIAL_LINKS)[number]['id']

