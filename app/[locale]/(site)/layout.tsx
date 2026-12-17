import dynamic from 'next/dynamic'
import { setRequestLocale } from 'next-intl/server'
import SiteFooter from '@/components/SiteFooter'

const HeaderAuth = dynamic(() => import('@/components/HeaderAuth'), { ssr: false })

export default async function SiteLayout({
  children,
  params: { locale },
}: {
  children: React.ReactNode
  params: { locale: string }
}) {
  setRequestLocale(locale)

  return (
    <>
      <HeaderAuth />
      <main className="site-main">{children}</main>
      <SiteFooter />
    </>
  )
}
