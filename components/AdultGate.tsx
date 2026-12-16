'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '@clerk/nextjs'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/navigation'
import styles from './AdultGate.module.css'

interface Props {
  /** Onboarding URL for signed-in members who haven't confirmed their age yet. */
  onboardingUrl: string
  children: React.ReactNode
}

/**
 * Age gate for adult novels, run in the browser so that novel and chapter
 * pages can be served as static pages. The age cookies are httpOnly, so they
 * are checked via /api/age-status. Content stays hidden until confirmed.
 * Signed-out visitors confirm on the page itself (no account needed);
 * signed-in members go through onboarding, which also restores their account
 * setting.
 */
export default function AdultGate({ onboardingUrl, children }: Props) {
  const t = useTranslations('ageGate')
  const { isLoaded, isSignedIn } = useAuth()
  const [status, setStatus] = useState<'checking' | 'verified' | 'ask'>('checking')
  const [pending, setPending] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch('/api/age-status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { verified: false }))
      .catch(() => ({ verified: false }))
      .then(({ verified }: { verified: boolean }) => {
        if (!cancelled) setStatus(verified ? 'verified' : 'ask')
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (status === 'ask' && isLoaded && isSignedIn) window.location.replace(onboardingUrl)
  }, [status, isLoaded, isSignedIn, onboardingUrl])

  async function confirm() {
    setPending(true)
    const res = await fetch('/api/age-status', { method: 'POST' }).catch(() => null)
    if (res?.ok) setStatus('verified')
    else setPending(false)
  }

  if (status === 'verified') return <>{children}</>
  if (status === 'checking') return null

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <div className={styles.badge}>18+</div>
        <h1 className={styles.title}>{t('title')}</h1>
        <p className={styles.desc}>{t('desc')}</p>
        <button type="button" className={styles.confirm} onClick={confirm} disabled={pending}>
          {t('confirm')}
        </button>
        <Link href="/" className={styles.leave}>
          {t('leave')}
        </Link>
      </div>
    </div>
  )
}
