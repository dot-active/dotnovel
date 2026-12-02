import { ClerkProvider } from '@clerk/nextjs'
import { zhCN, zhTW, enUS, jaJP, koKR, esES } from '@clerk/localizations'
import type { LocalizationResource } from '@clerk/types'
import { NextIntlClientProvider } from 'next-intl'
import { getMessages, setRequestLocale } from 'next-intl/server'
import { notFound } from 'next/navigation'
import Script from 'next/script'
import { routing } from '@/i18n/routing'
import { cormorant } from '../fonts'

// locale 到 Clerk 本地化的映射
const clerkLocalizations: Record<string, LocalizationResource> = {
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  en: enUS,
  ja: jaJP,
  ko: koKR,
  es: esES,
}

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }))
}

export default async function LocaleLayout({
  children,
  params: { locale },
}: {
  children: React.ReactNode
  params: { locale: string }
}) {
  if (!routing.locales.includes(locale as (typeof routing.locales)[number])) {
    notFound()
  }

  setRequestLocale(locale)

  const messages = await getMessages()
  const localization = clerkLocalizations[locale] ?? enUS

  return (
    <html lang={locale} className={cormorant.variable}>
      <body>
        <Script
          src="https://www.googletagmanager.com/gtag/js?id=G-7ZJJ3YS3JL"
          strategy="afterInteractive"
        />
        <Script id="google-analytics" strategy="afterInteractive">
          {`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-7ZJJ3YS3JL');
          `}
        </Script>
        <ClerkProvider
          localization={localization}
          afterSignUpUrl="/onboarding"
          appearance={{ layout: { unsafe_disableDevelopmentModeWarnings: true } }}
        >
          <NextIntlClientProvider messages={messages}>
            {children}
          </NextIntlClientProvider>
        </ClerkProvider>
      </body>
    </html>
  )
}
