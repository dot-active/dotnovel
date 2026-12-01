import { redirect } from 'next/navigation'
import { setRequestLocale } from 'next-intl/server'
import { auth, currentUser } from '@clerk/nextjs/server'
import { cookies } from 'next/headers'
import OnboardingForm from './_components/OnboardingForm'
import TrackSignUp from './_components/TrackSignUp'
import styles from './page.module.css'

// A registration counts as "new" for 24h after the Clerk account was
// created. Onboarding doubles as the age gate for returning users, so
// account age — not the page visit — is what identifies a fresh sign-up.
const NEW_SIGNUP_WINDOW_MS = 24 * 60 * 60 * 1000

export default async function OnboardingPage({
  params: { locale },
  searchParams,
}: {
  params: { locale: string }
  searchParams: { returnUrl?: string }
}) {
  setRequestLocale(locale)

  const { userId } = await auth()
  if (!userId) redirect(`/${locale}`)

  // Already confirmed — no need to see onboarding again
  const ageVerified = cookies().get('age_verified')?.value === '1'
  const returnUrl = searchParams.returnUrl ?? `/${locale}`
  if (ageVerified) redirect(returnUrl)

  // Check if already confirmed on another device via Clerk metadata
  const user = await currentUser()
  const alreadyConfirmedViaMetadata = user?.publicMetadata?.isAdult === true

  // GA4 sign_up: fire only for a genuinely new registration. The
  // TrackSignUp component itself guards against double-firing.
  // Note: Clerk's server-side User.createdAt is already a number
  // (milliseconds since epoch), not a Date — no .getTime() call.
  const isNewSignup =
    !!user && Date.now() - user.createdAt <= NEW_SIGNUP_WINDOW_MS
  // Sign-up method for the event: the OAuth provider when the account was
  // created that way, otherwise the generic Clerk label.
  const signupMethod = user?.externalAccounts?.[0]?.provider ?? 'clerk'

  return (
    <div className={styles.page}>
      {isNewSignup && user && (
        <TrackSignUp userId={user.id} method={signupMethod} />
      )}
      <OnboardingForm
        returnUrl={returnUrl}
        alreadyConfirmedViaMetadata={alreadyConfirmedViaMetadata}
      />
    </div>
  )
}
