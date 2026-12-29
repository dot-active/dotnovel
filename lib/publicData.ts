import { cache } from 'react'
import { unstable_cache, revalidatePath, revalidateTag } from 'next/cache'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { routing } from '@/i18n/routing'

/**
 * Reads for the public (reader-facing) pages.
 *
 * Novel and chapter pages are static pages (ISR): each is rendered once and
 * served from Vercel's cache until a write invalidates it, so the database is
 * only touched when a page is (re)generated. Their loaders below read the
 * database directly — a second, per-instance data cache underneath could hand
 * a regeneration stale data and freeze it into the page.
 *
 * Each of those pages carries its novel's tag (tagPage), so a write expires the
 * pages of that one novel. Expiring the whole site is expensive — about 3,700
 * pages then have to be rendered again — so keep invalidatePublicContent() for
 * the admin "clear cache" button and for callers that can't name the novel.
 *
 * The home page is static too, in two versions (see HomeContent). The novel
 * list still renders per request (search params, age cookie), so its loader
 * keeps a data cache; it refreshes at most daily because it sorts by view count.
 *
 * Writes made through the app call the invalidate* helpers below; the
 * Trigger.dev tasks and the manual translation script do so through
 * POST /api/revalidate (src/lib/notifyRevalidate.ts).
 */

const LIST_REVALIDATE_SECONDS = 24 * 60 * 60
const PUBLIC_CONTENT_TAG = 'public-content'

const contentCache = { tags: [PUBLIC_CONTENT_TAG], revalidate: false as const }
const listCache = { tags: [PUBLIC_CONTENT_TAG], revalidate: LIST_REVALIDATE_SECONDS }

// Route patterns must include the route groups, as in the app/ folder; without
// them revalidatePath matches nothing.
const NOVEL_PAGE = '/[locale]/(site)/novels/[id]'
const CHAPTER_PAGE = '/[locale]/(reading)/novels/[id]/chapters/[chapterId]'

const novelTag = (novelId: string) => `novel:${novelId}`

/**
 * Attach a cache tag to the static page being rendered, so revalidateTag(tag)
 * expires it. Next 14 takes page tags from the cached calls made while
 * rendering, hence this one, which caches nothing but a constant.
 */
const tagPage = (tag: string) =>
  unstable_cache(async () => 1, ['page-tag', tag], { tags: [tag], revalidate: false })()

/** The home page and the novel lists only. */
export function invalidateLists() {
  revalidateTag(PUBLIC_CONTENT_TAG)
}

/** One novel's content changed: expire its novel and chapter pages, and the lists. */
export function invalidateNovel(novelId: string) {
  revalidateTag(novelTag(novelId))
  invalidateLists()
}

/** Everything: expire every novel and chapter page, and the lists. */
export function invalidatePublicContent() {
  revalidateTag(PUBLIC_CONTENT_TAG)
  revalidatePath(NOVEL_PAGE, 'page')
  revalidatePath(CHAPTER_PAGE, 'page')
}

/** Something only the novel page shows changed (counters, volumes): keep its chapter pages. */
export function invalidateNovelPages(novelId: string) {
  for (const locale of routing.locales) revalidatePath(`/${locale}/novels/${novelId}`)
}

/**
 * Comments changed. With a chapter, expire only that chapter's pages; without
 * one (admin bulk actions), expire every chapter page.
 */
export function invalidateCommentCounts(target?: { novelId: string; chapterId: string }) {
  if (!target) {
    revalidatePath(CHAPTER_PAGE, 'page')
    return
  }
  for (const locale of routing.locales) {
    revalidatePath(`/${locale}/novels/${target.novelId}/chapters/${target.chapterId}`)
  }
}

// ── Home ──────────────────────────────────────────────────────────────────

export async function getHomeNovels(locale: string, ageVerified: boolean) {
  await tagPage(PUBLIC_CONTENT_TAG)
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
}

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

export const getNovelMeta = cache(
  async (id: string, locale: string) => {
    await tagPage(novelTag(id))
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
  }
)

export const getNovelDetail = cache(
  async (id: string, locale: string) => {
    await tagPage(novelTag(id))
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
  }
)

// ── Chapter reader ────────────────────────────────────────────────────────

export const getChapterMeta = cache(
  async (id: string, chapterId: string, locale: string) => {
    await tagPage(novelTag(id))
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
  }
)

export const getChapterPage = cache(
  async (id: string, chapterId: string, locale: string) => {
    await tagPage(novelTag(id))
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
        // Only which locales exist, not their text: pulling every language's
        // full content (~6x what the page shows) used up Neon's egress quota.
        translations: { where: { status: 'published' }, select: { locale: true, title: true } },
      },
    })
    if (!chapter) return null

    const [current, novelCards, prevChapter, nextChapter] = await Promise.all([
      prisma.chapterTranslation.findFirst({
        where: { chapterId, locale, status: 'published' },
        select: { locale: true, title: true, content: true },
      }),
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

    // Same shape as before for the page: the current locale carries its text,
    // the others are listed only so the language switcher knows they exist.
    const translations = [
      ...(current ? [current] : []),
      ...chapter.translations.filter((tr) => tr.locale !== locale).map((tr) => ({ ...tr, content: '' })),
    ]

    return { chapter: { ...chapter, translations }, novelCards, prevChapter, nextChapter }
  }
)

/** Top-level comment count per paragraph, keyed by paragraph index. */
export const getChapterCommentCounts = cache(async (chapterId: string) => {
  const rows = await prisma.comment.groupBy({
    by: ['paragraphIndex'],
    where: { chapterId, isDeleted: false, parentId: null },
    _count: { id: true },
  })
  const counts: Record<number, number> = {}
  rows.forEach((c) => { counts[c.paragraphIndex] = c._count.id })
  return counts
})
