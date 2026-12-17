import type { Metadata } from 'next'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import { getTranslations, setRequestLocale } from 'next-intl/server'
import { Link } from '@/i18n/navigation'
import { getNovelDetail, getNovelMeta } from '@/lib/publicData'
import AdultGate from '@/components/AdultGate'
import { formatCount } from '@/lib/formatCount'
import { SITE_URL } from '@/lib/site'
import { getAudiobookUrl } from '@/lib/social'
import { routing } from '@/i18n/routing'
import FavoriteButton from './_components/FavoriteButton'
import FavoriteCount from './_components/FavoriteCount'
import VolumeAccordion from './_components/VolumeAccordion'
import styles from './page.module.css'

// Served as a static page (see the chapter page for the rules). Content edits
// invalidate it immediately; the daily revalidation only refreshes the view and
// favorite counters, which change without an invalidation.
export const revalidate = 86400
export function generateStaticParams() {
  return []
}

const LOCALE_FLAGS: Record<string, string> = {
  'zh-CN': '🇨🇳',
  'zh-TW': '🇹🇼',
  en: '🇺🇸',
  ja: '🇯🇵',
  ko: '🇰🇷',
  es: '🇪🇸',
}

function formatWords(chars: number, locale: string): string {
  if (locale.startsWith('zh') || locale === 'ja') {
    if (chars >= 10000) return `${(chars / 10000).toFixed(1)}万字`
    if (chars >= 1000) return `${(chars / 1000).toFixed(1)}千字`
    return `${chars}字`
  }
  if (locale === 'ko') {
    if (chars >= 10000) return `${(chars / 10000).toFixed(1)}만자`
    if (chars >= 1000) return `${(chars / 1000).toFixed(1)}천자`
    return `${chars}자`
  }
  if (chars >= 1000) return `${(chars / 1000).toFixed(1)}K`
  return `${chars}`
}

function formatCharStat(chars: number, locale: string): string {
  if (locale.startsWith('zh') || locale === 'ja') {
    if (chars >= 10000) return `${(chars / 10000).toFixed(1)}万`
    return `${(chars / 1000).toFixed(0)}千`
  }
  if (locale === 'ko') {
    if (chars >= 10000) return `${(chars / 10000).toFixed(1)}만`
    return `${(chars / 1000).toFixed(0)}천`
  }
  return `${(chars / 1000).toFixed(0)}K`
}

export async function generateMetadata({
  params: { locale, id },
}: {
  params: { locale: string; id: string }
}): Promise<Metadata> {
  const { translation, publishedLocales, coverUrl } = await getNovelMeta(id, locale)

  const title = translation?.metaTitle || translation?.title || '小说详情'
  const description = translation?.metaDescription || translation?.description || ''

  const pathSuffix = `novels/${id}`
  const canonical = `${SITE_URL}/${locale}/${pathSuffix}`
  const languages: Record<string, string> = {}
  for (const row of publishedLocales) {
    if (routing.locales.includes(row.locale as (typeof routing.locales)[number])) {
      languages[row.locale] = `${SITE_URL}/${row.locale}/${pathSuffix}`
    }
  }

  return {
    title,
    description,
    // undefined rather than '' so no empty <meta name="keywords"> is emitted
    keywords: translation?.metaKeywords || undefined,
    alternates: { canonical, languages },
    openGraph: {
      title,
      description,
      url: canonical,
      type: 'book',
      ...(coverUrl ? { images: [{ url: coverUrl }] } : {}),
    },
    twitter: {
      card: coverUrl ? 'summary_large_image' : 'summary',
      title,
      description,
      ...(coverUrl ? { images: [coverUrl] } : {}),
    },
  }
}

export default async function NovelDetailPage({
  params: { locale, id },
}: {
  params: { locale: string; id: string }
}) {
  setRequestLocale(locale)
  const t = await getTranslations('novel')
  const tNav = await getTranslations('nav')
  const detail = await getNovelDetail(id, locale)

  if (!detail || detail.novel.translations.length === 0) notFound()
  const { novel, chapterLengths } = detail

  const tr = novel.translations[0]

  const hasVolumes = novel.volumes.length > 0

  // All published chapters (unvolumed + inside volumes), globally ordered — for stats & "start reading"
  const allChapters = [...novel.chapters, ...novel.volumes.flatMap((v) => v.chapters)].sort(
    (a, b) => a.order - b.order
  )

  const totalChars = allChapters.reduce(
    (sum, ch) => sum + (chapterLengths[ch.id] ?? 0),
    0
  )
  const firstChapter = allChapters[0]
  const isLive = novel.status === 'ONGOING'
  const audiobookUrl = getAudiobookUrl(novel.id)

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Book',
    name: tr.title,
    author: { '@type': 'Person', name: novel.author },
    ...(tr.description ? { description: tr.description } : {}),
    ...(novel.coverUrl ? { image: novel.coverUrl } : {}),
    url: `${SITE_URL}/${locale}/novels/${novel.id}`,
    inLanguage: locale,
    numberOfPages: allChapters.length,
  }

  const onboardingUrl = `/${locale}/onboarding?returnUrl=${encodeURIComponent(`/${locale}/novels/${id}`)}`

  const content = (
    <div>
      <script
        type="application/ld+json"
        // eslint-disable-next-line react/no-danger
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
      />
      {/* Breadcrumb */}
      <div className={styles.crumbs}>
        <Link href="/novels">{tNav('novels')}</Link>
        <span className={styles.crumbSep}>/</span>
        <span>{tr.title}</span>
      </div>

      {/* Book head: cover | meta | rail */}
      <section className={styles.bookHead}>
        {/* Cover */}
        <div className={styles.coverStack}>
          <div className={styles.cover}>
            {novel.coverUrl ? (
              <Image
                src={novel.coverUrl}
                alt={tr.title}
                fill
                sizes="280px"
                priority
                className={styles.coverImg}
              />
            ) : (
              <>
                <div className={styles.coverTop}>{novel.sourceLocale}</div>
                <div className={styles.coverTitle}>{tr.title.slice(0, 8)}</div>
                <div className={styles.coverBot}>{t('writtenBy', { author: novel.author })}</div>
              </>
            )}
          </div>
        </div>

        {/* Meta */}
        <div className={styles.bookMeta}>
          <h1 className={styles.title}>{tr.title}</h1>

          <div className={styles.byRow}>
        
              <div className={styles.byRole}>{t('authorLabel')}</div>
              <Link href={`/novels?q=${encodeURIComponent(novel.author)}`} className={styles.byName}>
                {novel.author}
              </Link>

              <div className={styles.langGroup}>
                <div className={styles.byRole}>{t('languageLabel')}</div>
                <div className={styles.byName}>{LOCALE_FLAGS[novel.sourceLocale] ?? novel.sourceLocale}</div>
              </div>

          </div>

          <div className={styles.tags}>
            <span className={`${styles.tag} ${isLive ? styles.tagLive : styles.tagCompleted}`}>
              {isLive ? `● ${t('status.ONGOING')}` : t(`status.${novel.status}`)}
            </span>
          </div>

          {tr.description && (
            <p className={styles.blurb}>{tr.description}</p>
          )}

          <div className={styles.actions}>
            {firstChapter && (
              <Link
                href={`/novels/${novel.id}/chapters/${firstChapter.id}`}
                className={styles.readBtn}
              >
                {t('startReading')}
              </Link>
            )}
            {audiobookUrl && (
              <a href={audiobookUrl} target="_blank" rel="noopener" className={styles.listenBtn}>
                {t('listenAudiobook')}
              </a>
            )}
            <FavoriteButton novelId={novel.id} />
          </div>
        </div>

        {/* Rail */}
        <aside className={styles.rail}>
          <div className={styles.statGrid}>
            <div className={styles.stat}>
              <div className={styles.statN}>{allChapters.length}</div>
              <div className={styles.statL}>{t('chapters')}</div>
            </div>
            <div className={styles.stat}>
              <div className={styles.statN}>{formatCharStat(totalChars, locale)}</div>
              <div className={styles.statL}>{t('words')}</div>
            </div>
            <div className={styles.stat}>
              <div className={styles.statN}>{formatCount(novel.viewCount)}</div>
              <div className={styles.statL}>{t('views')}</div>
            </div>
            <div className={styles.stat}>
              <div className={styles.statN}>
                <FavoriteCount novelId={novel.id} initial={novel.favoriteCount} />
              </div>
              <div className={styles.statL}>{t('favoritesLabel')}</div>
            </div>
          </div>
        </aside>
      </section>

      {/* Chapter list */}
      <section className={styles.chaptersSection}>
        {allChapters.length === 0 ? (
          <p className={styles.noChapters}>{t('noChapters')}</p>
        ) : hasVolumes ? (
          // Volume view: unvolumed "other chapters" first, then volume accordions
          <div>
            {novel.chapters.length > 0 && (
              <div className={styles.chapTable}>
                {novel.chapters.map((chapter, i) => renderChapterRow(chapter, i))}
              </div>
            )}
            {novel.volumes.map((volume, vi) => {
              const volTitle = volume.translations[0]?.title ?? '未命名'
              return (
                <VolumeAccordion
                  key={volume.id}
                  title={volTitle}
                  count={volume.chapters.length}
                  defaultOpen={vi === 0}
                >
                  <div className={styles.chapTable}>
                    {volume.chapters.map((chapter, i) => renderChapterRow(chapter, i))}
                  </div>
                </VolumeAccordion>
              )
            })}
          </div>
        ) : (
          // No volumes: original flat list (unchanged)
          <div className={styles.chapTable}>
            {novel.chapters.map((chapter, i) => renderChapterRow(chapter, i))}
          </div>
        )}
      </section>
    </div>
  )

  return novel.isAdult ? <AdultGate onboardingUrl={onboardingUrl}>{content}</AdultGate> : content

  function renderChapterRow(
    chapter: { id: string; createdAt: Date; translations: { title: string }[] },
    i: number
  ) {
    const chTr = chapter.translations[0]
    const wordCount = chapterLengths[chapter.id] ?? 0
    const dateStr = new Date(chapter.createdAt).toLocaleDateString(locale, {
      month: 'long',
      day: 'numeric',
    })
    return (
      <Link
        key={chapter.id}
        href={`/novels/${novel!.id}/chapters/${chapter.id}`}
        className={styles.chap}
      >
        <span className={styles.chapIdx}>{i + 1}.</span>
        <div className={styles.chapName}>{chTr?.title ?? ''}</div>
        <span className={styles.chapWhen}>{dateStr}</span>
        <span className={styles.chapLen}>{formatWords(wordCount, locale)}</span>
      </Link>
    )
  }
}
