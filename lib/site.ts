import { routing } from '@/i18n/routing'

// Production origin. novelphere.com 308-redirects to www, so www is canonical.
const PRODUCTION_URL = 'https://www.novelphere.com'

// Canonical site origin, no trailing slash. Used for metadataBase, sitemap,
// robots.txt, canonical URLs, and OG/Twitter absolute URLs.
// Order: NEXT_PUBLIC_APP_URL if set; otherwise the production domain on any
// Vercel production build (so a missing env var can never publish localhost
// URLs to search engines); otherwise localhost for local development.
function resolveSiteUrl(): string {
  const fromEnv = process.env.NEXT_PUBLIC_APP_URL?.trim()
  if (fromEnv) return fromEnv.replace(/\/$/, '')
  if (process.env.VERCEL_ENV === 'production') return PRODUCTION_URL
  return 'http://localhost:3000'
}

export const SITE_URL = resolveSiteUrl()

// Builds a canonical URL + per-locale hreflang alternates for a page that
// exists at the same path under every locale prefix.
export function buildAlternates(locale: string, pathAfterLocale: string) {
  const suffix = pathAfterLocale ? `/${pathAfterLocale}` : ''
  const languages: Record<string, string> = {}
  for (const l of routing.locales) {
    languages[l] = `${SITE_URL}/${l}${suffix}`
  }
  languages['x-default'] = `${SITE_URL}/${routing.defaultLocale}${suffix}`
  return {
    canonical: `${SITE_URL}/${locale}${suffix}`,
    languages,
  }
}
