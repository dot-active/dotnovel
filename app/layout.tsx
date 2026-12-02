import type { Metadata } from 'next'
import { SITE_URL } from '@/lib/site'
import './globals.css'

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: 'NovelPhere · Read & Publish Novels in Any Language',
  description: 'Write once, be read everywhere. dotnovel uses AI to instantly translate novels into 6+ languages, connecting writers with readers worldwide.',
  icons: {
    icon: [
      { url: '/favicons/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
      { url: '/favicons/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
    ],
    apple: { url: '/favicons/apple-touch-icon.png' },
    other: [
      { url: '/favicons/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/favicons/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
  },
  manifest: '/favicons/site.webmanifest',
}

// <html>/<body> live in app/[locale]/layout.tsx (and app/(auth)/layout.tsx),
// where the locale is a route param. Reading it here with getLocale() would
// read request headers and force every page into dynamic rendering, which
// stopped novel and chapter pages from being cached as static pages.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return children
}
