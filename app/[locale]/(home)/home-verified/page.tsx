import HomeContent, { homeMetadata } from '../_components/HomeContent'

// Static. Content edits refresh it at once (invalidateLists); the daily
// revalidation keeps the trending list, sorted by view count, up to date.
export const revalidate = 86400

export const generateMetadata = homeMetadata

export default function VerifiedHomePage({ params: { locale } }: { params: { locale: string } }) {
  return <HomeContent locale={locale} ageVerified={true} />
}
