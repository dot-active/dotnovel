'use client'

import { useEffect, useState } from 'react'

interface Props {
  /** Absolute onboarding URL to send unverified visitors to, e.g. /en/onboarding?returnUrl=… */
  onboardingUrl: string
  children: React.ReactNode
}

/**
 * Age gate for adult novels, run in the browser so that novel and chapter
 * pages can be served as static pages (reading the age_verified cookie during
 * the page render would make every request render dynamically and hit the
 * database). The cookie is httpOnly, so it is checked via /api/age-status.
 * Content stays hidden until verification is confirmed.
 */
export default function AdultGate({ onboardingUrl, children }: Props) {
  const [verified, setVerified] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch('/api/age-status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : { verified: false }))
      .catch(() => ({ verified: false }))
      .then(({ verified }: { verified: boolean }) => {
        if (cancelled) return
        if (verified) setVerified(true)
        else window.location.replace(onboardingUrl)
      })
    return () => {
      cancelled = true
    }
  }, [onboardingUrl])

  return verified ? <>{children}</> : null
}
