import { getTranslations } from 'next-intl/server'
import { Link } from '@/i18n/navigation'
import { SOCIAL_LINKS, type SocialId } from '@/lib/social'

// Inline paths: the brand icon package is not a dependency of this project.
const ICONS: Record<SocialId, React.ReactNode> = {
  youtube: (
    <>
      <rect x="2" y="5" width="20" height="14" rx="4" />
      <path d="M10 9v6l5-3z" fill="currentColor" />
    </>
  ),
  instagram: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.2" cy="6.8" r="0.6" fill="currentColor" />
    </>
  ),
  x: <path d="M4 4l16 16M20 4L4 20" />,
}

export default async function SiteFooter() {
  const t = await getTranslations('footer')

  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <span>© 2026 NovelPhere</span>
        <div className="site-footer__links">
          <nav className="site-footer__nav">
            <Link href="/about">{t('about')}</Link>
            <Link href="/terms">{t('terms')}</Link>
            <Link href="/about#contact">{t('contact')}</Link>
          </nav>
          <div className="site-footer__social">
            {SOCIAL_LINKS.map(({ id, label, url }) => (
              <a key={id} href={url} target="_blank" rel="noopener" aria-label={label} title={label}>
                <svg
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  {ICONS[id]}
                </svg>
              </a>
            ))}
          </div>
        </div>
      </div>
    </footer>
  )
}
