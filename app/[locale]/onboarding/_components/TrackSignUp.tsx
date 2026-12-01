'use client'

import { useEffect, useRef } from 'react'
import { trackSignUp } from '@/lib/analytics'

interface Props {
  userId: string
  method: string
}

/**
 * Fires the GA4 `sign_up` event exactly once for a newly registered user.
 *
 * Rendered on the onboarding page only when the server determined the
 * Clerk account was created very recently (see page.tsx). Onboarding is
 * also the age gate for returning users, so the server-side recency check
 * is what separates a fresh registration from a returning sign-in.
 *
 * The per-user localStorage flag is the second guard: even if the user
 * revisits onboarding inside the recency window, the event fires once.
 * If gtag.js has not loaded yet (it loads afterInteractive), retry a few
 * times, then give up silently — analytics must never break the page.
 */
export default function TrackSignUp({ userId, method }: Props) {
  const attemptedRef = useRef(false)

  useEffect(() => {
    if (attemptedRef.current) return
    attemptedRef.current = true

    const storageKey = `np_signup_tracked_${userId}`
    try {
      if (window.localStorage.getItem(storageKey) === '1') return
    } catch {
      // Storage unavailable (e.g. private mode) — still fire once per mount.
    }

    let tries = 0
    const tryFire = () => {
      tries += 1
      if (trackSignUp(method)) {
        try {
          window.localStorage.setItem(storageKey, '1')
        } catch {
          // Ignore storage errors.
        }
        return
      }
      if (tries < 8) {
        window.setTimeout(tryFire, 500 * tries)
      }
    }
    tryFire()
  }, [userId, method])

  return null
}
