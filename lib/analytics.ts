/**
 * Minimal GA4 event helpers.
 *
 * The site loads gtag.js directly in app/layout.tsx, so events go through
 * window.gtag. Every helper is a no-op when analytics is absent, and
 * analytics must never throw into the calling flow.
 */

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void
  }
}

/** Fire the GA4 recommended `sign_up` event. Returns true if it was sent. */
export function trackSignUp(method = 'clerk'): boolean {
  try {
    if (typeof window === 'undefined') return false
    if (typeof window.gtag !== 'function') return false
    window.gtag('event', 'sign_up', { method })
    return true
  } catch {
    // Analytics must never break sign-up.
    return false
  }
}
