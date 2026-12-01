import { defineRouting } from 'next-intl/routing'

export const routing = defineRouting({
  locales: ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es'],
  defaultLocale: 'zh-CN',
  localePrefix: 'always',
})

export type Locale = (typeof routing.locales)[number]

/** Guards translation writes: rows stored under any other code (e.g. "jp",
 *  "kr", "cn-TW") can never be served, since only these locales are routed. */
export function isSupportedLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (routing.locales as readonly string[]).includes(value)
}
