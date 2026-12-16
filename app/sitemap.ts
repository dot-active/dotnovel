import type { MetadataRoute } from 'next'
import { prisma } from '@/lib/prisma'
import { routing } from '@/i18n/routing'
import { SITE_URL } from '@/lib/site'

// Novel pages are listed for every work. Chapter pages are listed for Featured,
// non-adult novels only, up to MAX_CHAPTER_URLS, so the sitemap stays quick to
// generate and well under the 50k-URL cap; other chapters are found through
// links on the novel pages.
// Regenerate at most hourly — crawlers fetch this often, and each regeneration
// wakes the database.
export const revalidate = 3600

const MAX_CHAPTER_URLS = 5000

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const novels = await prisma.novel.findMany({
    where: { publishStatus: 'published' },
    select: {
      id: true,
      updatedAt: true,
      translations: { where: { status: 'published' }, select: { locale: true } },
    },
  })

  const entries: MetadataRoute.Sitemap = []

  for (const locale of routing.locales) {
    entries.push({ url: `${SITE_URL}/${locale}`, changeFrequency: 'daily', priority: 1 })
    entries.push({ url: `${SITE_URL}/${locale}/novels`, changeFrequency: 'daily', priority: 0.8 })
  }

  const localeSet = new Set<string>(routing.locales)
  for (const novel of novels) {
    for (const tr of novel.translations) {
      if (!localeSet.has(tr.locale)) continue
      entries.push({
        url: `${SITE_URL}/${tr.locale}/novels/${novel.id}`,
        lastModified: novel.updatedAt,
        changeFrequency: 'weekly',
        priority: 0.6,
      })
    }
  }

  const chapters = await prisma.chapter.findMany({
    where: {
      publishStatus: 'published',
      novel: { publishStatus: 'published', isFeatured: true, isAdult: false },
    },
    // Early chapters of every novel first, so the cap never drops a whole work.
    orderBy: [{ order: 'asc' }, { novelId: 'asc' }],
    take: MAX_CHAPTER_URLS,
    select: {
      id: true,
      novelId: true,
      updatedAt: true,
      novel: { select: { translations: { where: { status: 'published' }, select: { locale: true } } } },
      translations: { where: { status: 'published' }, select: { locale: true } },
    },
  })

  let chapterUrls = 0
  for (const chapter of chapters) {
    const novelLocales = new Set(chapter.novel.translations.map((tr) => tr.locale))
    for (const tr of chapter.translations) {
      if (!localeSet.has(tr.locale) || !novelLocales.has(tr.locale)) continue
      if (chapterUrls >= MAX_CHAPTER_URLS) return entries
      chapterUrls++
      entries.push({
        url: `${SITE_URL}/${tr.locale}/novels/${chapter.novelId}/chapters/${chapter.id}`,
        lastModified: chapter.updatedAt,
        changeFrequency: 'monthly',
        priority: 0.5,
      })
    }
  }

  return entries
}
