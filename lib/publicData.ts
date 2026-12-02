import { unstable_cache, revalidateTag } from 'next/cache'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

/**
 * Cached reads for the public (reader-facing) pages.
 *
 * Every page view and every crawler hit used to run its queries straight
 * against Neon, which keeps the compute from ever suspending. These readers
 * go through the Next data cache instead, so the database is only touched on
 * a cache miss.
 *
 * Freshness: content entries (novel/chapter pages, categories, comment
 * counts) never expire on a timer — a crawler walking thousands of chapter
 * pages would otherwise wake the database again for every page whose entry
 * had lapsed. The home page and novel list, which sort by view count, refresh
 * at most daily (LIST_REVALIDATE_SECONDS). Writes made through the
 * app call invalidatePublicContent() / invalidateCommentCounts() so they show
 * up right away; the Trigger.dev tasks and the manual translation script flush
 * it through POST /api/revalidate (src/lib/notifyRevalidate.ts) when they
 * finish. If that is not configured, their writes only appear after the next
 * in-app write or deployment.
 *
 * Cached values round-trip through JSON, so Date fields come back as strings.
 */

const LIST_REVALIDATE_SECONDS = 24 * 60 * 60
const PUBLIC_CONTENT_TAG = 'public-content'
const COMMENT_COUNTS_TAG = 'comment-counts'

const contentCache = { tags: [PUBLIC_CONTENT_TAG], revalidate: false as const }
const listCache = { tags: [PUBLIC_CONTENT_TAG], revalidate: LIST_REVALIDATE_SECONDS }

export function invalidatePublicContent() {
  revalidateTag(PUBLIC_CONTENT_TAG)
}

const commentCountsTag = (chapterId: string) => `${COMMENT_COUNTS_TAG}:${chapterId}`

/**
 * Pass the chapter whose comments changed so only that chapter's pages are
 * refreshed; chapter pages are cached as static pages, and flushing the shared
 * tag would expire every one of them. Without an id, all counts are flushed.
 */
export function invalidateCommentCounts(chapterId?: string) {
  revalidateTag(chapterId ? commentCountsTag(chapterId) : COMMENT_COUNTS_TAG)
}

// ── Home ──────────────────────────────────────────────────────────────────

export const getHomeNovels = unstable_cache(
  async (locale: string, ageVerified: boolean) => {
    const adultFilter = ageVerified ? {} : { isAdult: false as const }
    const [featuredNovels, trendingNovels] = await Promise.all([
      prisma.novel.findMany({
        where: {
          isFeatured: true,
          publishStatus: 'published',
          translations: { some: { locale } },
          ...adultFilter,
        },
        select: {
          id: true,
          title: true,
          author: true,
          coverUrl: true,
          translations: {
            where: { locale },
            select: { title: true, description: true },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 8,
      }),
      prisma.novel.findMany({
        where: {
          publishStatus: 'published',
          translations: { some: { locale } },
          ...adultFilter,
        },
        select: {
          id: true,
          title: true,
          author: true,
          viewCount: true,
          translations: {
            where: { locale },
            select: { title: true },
          },
        },
        orderBy: { viewCount: 'desc' },
        take: 8,
      }),
    ])
    return { featuredNovels, trendingNovels }
  },
  ['home-novels'],
  listCache
)

// ── Novel list ────────────────────────────────────────────────────────────

export const getNovelList = unstable_cache(
  async (params: {
    locale: string
    ageVerified: boolean
    q: string
    categories: string[]
    sort: string
    page: number
    perPage: number
  }) => {
    const { locale, ageVerified, q, categories, sort, page, perPage } = params

    const orderBy =
      sort === 'views'
        ? { viewCount: 'desc' as const }
        : sort === 'favorites'
        ? { favoriteCount: 'desc' as const }
        : { updatedAt: 'desc' as const }

    const where = {
      publishStatus: 'published',
      ...(ageVerified ? {} : { isAdult: false }),
      ...(categories.length > 0
        ? { categories: { some: { category: { slug: { in: categories } } } } }
        : {}),
      ...(q
        ? {
            AND: [
              { translations: { some: { locale } } },
              {
                OR: [
                  { translations: { some: { locale, title: { contains: q, mode: 'insensitive' as const } } } },
                  { translations: { some: { locale, description: { contains: q, mode: 'insensitive' as const } } } },
                  { author: { contains: q, mode: 'insensitive' as const } },
                ],
              },
            ],
          }
        : { translations: { some: { locale } } }),
    }

    const [novels, total] = await Promise.all([
      prisma.novel.findMany({
        where,
        select: {
          id: true,
          title: true,
          author: true,
          description: true,
          coverUrl: true,
          status: true,
          viewCount: true,
          favoriteCount: true,
          translations: { where: { locale }, select: { title: true, description: true } },
          _count: { select: { chapters: { where: { translations: { some: { locale, status: 'published' } } } } } },
        },
        orderBy,
        take: perPage,
        skip: (page - 1) * perPage,
      }),
      prisma.novel.count({ where }),
    ])
    return { novels, total }
  },
  ['novel-list'],
  listCache
)

export const getCategories = unstable_cache(
  () => prisma.category.findMany({ orderBy: { slug: 'asc' } }),
  ['categories'],
  contentCache
)

// ── Novel detail ──────────────────────────────────────────────────────────

export const getNovelMeta = unstable_cache(
  async (id: string, locale: string) => {
    const [translation, publishedLocales, novel] = await Promise.all([
      prisma.novelTranslation.findFirst({
        where: { novelId: id, locale, status: 'published' },
        select: {
          title: true,
          description: true,
          metaTitle: true,
          metaDescription: true,
          metaKeywords: true,
        },
      }),
      prisma.novelTranslation.findMany({
        where: { novelId: id, status: 'published' },
        select: { locale: true },
      }),
      prisma.novel.findUnique({ where: { id }, select: { coverUrl: true } }),
    ])
    return { translation, publishedLocales, coverUrl: novel?.coverUrl ?? null }
  },
  ['novel-meta'],
  contentCache
)

export const getNovelDetail = unstable_cache(
  async (id: string, locale: string) => {
    const novel = await prisma.novel.findFirst({
      where: { id, publishStatus: 'published' },
      include: {
        translations: { where: { locale } },
        chapters: {
          where: { volumeId: null, translations: { some: { locale, status: 'published' } } },
          orderBy: { order: 'asc' },
          select: {
            id: true,
            order: true,
            createdAt: true,
            translations: { where: { locale, status: 'published' }, select: { title: true } },
          },
        },
        volumes: {
          orderBy: { order: 'asc' },
          include: {
            translations: { where: { locale }, select: { title: true } },
            chapters: {
              where: { translations: { some: { locale, status: 'published' } } },
              orderBy: { order: 'asc' },
              select: {
                id: true,
                order: true,
                createdAt: true,
                translations: { where: { locale, status: 'published' }, select: { title: true } },
              },
            },
          },
        },
      },
    })
    if (!novel) return null

    // Fetch only content lengths (not the text itself) to avoid pulling the
    // entire novel's translated text over the wire just to show word counts.
    const chapterIds = [...novel.chapters, ...novel.volumes.flatMap((v) => v.chapters)].map((ch) => ch.id)
    const lengthRows =
      chapterIds.length > 0
        ? await prisma.$queryRaw<{ chapterId: string; len: number }[]>(
            Prisma.sql`SELECT "chapterId", LENGTH(content) AS len FROM chapter_translations WHERE locale = ${locale} AND status = 'published' AND "chapterId" IN (${Prisma.join(chapterIds)})`
          )
        : []
    const chapterLengths: Record<string, number> = {}
    for (const r of lengthRows) chapterLengths[r.chapterId] = Number(r.len)

    return { novel, chapterLengths }
  },
  ['novel-detail'],
  contentCache
)

// ── Chapter reader ────────────────────────────────────────────────────────

export const getChapterMeta = unstable_cache(
  async (id: string, chapterId: string, locale: string) => {
    const [translation, chapterTr, chapterLocales] = await Promise.all([
      prisma.novelTranslation.findFirst({
        where: { novelId: id, locale, status: 'published' },
        select: {
          title: true,
          description: true,
          metaTitle: true,
          metaDescription: true,
          metaKeywords: true,
          novel: { select: { coverUrl: true } },
        },
      }),
      prisma.chapterTranslation.findFirst({
        where: { chapterId, locale, status: 'published' },
        select: { title: true },
      }),
      prisma.chapterTranslation.findMany({
        where: { chapterId, status: 'published' },
        select: { locale: true },
      }),
    ])
    return { translation, chapterTr, chapterLocales }
  },
  ['chapter-meta'],
  contentCache
)

export const getChapterPage = unstable_cache(
  async (id: string, chapterId: string, locale: string) => {
    const chapter = await prisma.chapter.findFirst({
      where: { id: chapterId, novelId: id },
      include: {
        novel: {
          select: {
            title: true,
            isAdult: true,
            translations: { select: { locale: true, title: true } },
          },
        },
        translations: { where: { status: 'published' }, select: { locale: true, title: true, content: true } },
      },
    })
    if (!chapter) return null

    const [novelCards, prevChapter, nextChapter] = await Promise.all([
      prisma.novelCard.findMany({
        where: { novelId: id, isActive: true },
        include: {
          translations: {
            where: { locale, status: 'published' },
            include: {
              entries: {
                where: { fromChapter: { lte: chapter.order } },
                orderBy: { order: 'asc' },
              },
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.chapter.findFirst({
        where: {
          novelId: id,
          order: { lt: chapter.order },
          translations: { some: { locale, status: 'published' } },
        },
        orderBy: { order: 'desc' },
        select: { id: true, translations: { where: { locale, status: 'published' }, select: { title: true } } },
      }),
      prisma.chapter.findFirst({
        where: {
          novelId: id,
          order: { gt: chapter.order },
          translations: { some: { locale, status: 'published' } },
        },
        orderBy: { order: 'asc' },
        select: { id: true, translations: { where: { locale, status: 'published' }, select: { title: true } } },
      }),
    ])

    // The reader only shows this locale's text; the other translations are
    // needed just for the language switcher (locale + title). Dropping their
    // content keeps each cache entry ~1/6 the size — entries holding every
    // translation's full text overflowed the Data Cache and got evicted.
    const slimChapter = {
      ...chapter,
      translations: chapter.translations.map((tr) =>
        tr.locale === locale ? tr : { ...tr, content: '' }
      ),
    }

    return { chapter: slimChapter, novelCards, prevChapter, nextChapter }
  },
  ['chapter-page'],
  contentCache
)

/** Top-level comment count per paragraph, keyed by paragraph index. */
export function getChapterCommentCounts(chapterId: string) {
  // Built per call so the cache entry (and the page that renders it) carries a
  // tag for this chapter as well as the shared one.
  return unstable_cache(
    async () => {
      const rows = await prisma.comment.groupBy({
        by: ['paragraphIndex'],
        where: { chapterId, isDeleted: false, parentId: null },
        _count: { id: true },
      })
      const counts: Record<number, number> = {}
      rows.forEach((c) => { counts[c.paragraphIndex] = c._count.id })
      return counts
    },
    ['chapter-comment-counts', chapterId],
    { tags: [COMMENT_COUNTS_TAG, commentCountsTag(chapterId)], revalidate: false }
  )()
}
