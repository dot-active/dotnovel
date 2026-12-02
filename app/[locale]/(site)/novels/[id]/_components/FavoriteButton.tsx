'use client'

import { useEffect, useState } from 'react'
import { useAuth, SignInButton } from '@clerk/nextjs'
import { useTranslations } from 'next-intl'
import { FAVORITE_CHANGED_EVENT, type FavoriteChangedDetail } from './FavoriteCount'
import styles from './FavoriteButton.module.css'

interface Props {
  novelId: string
}

export default function FavoriteButton({ novelId }: Props) {
  const { isSignedIn } = useAuth()
  const t = useTranslations('novel')
  const [favorited, setFavorited] = useState(false)
  const [loading, setLoading] = useState(false)

  // The novel page is a static page shared by every visitor, so the signed-in
  // user's favorite state is fetched here rather than rendered on the server.
  useEffect(() => {
    if (!isSignedIn) return
    let cancelled = false
    fetch(`/api/favorites?novelId=${encodeURIComponent(novelId)}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { favorited: boolean } | null) => {
        if (!cancelled && data) setFavorited(data.favorited)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isSignedIn, novelId])

  async function toggle() {
    setLoading(true)
    try {
      const res = await fetch('/api/favorites', {
        method: favorited ? 'DELETE' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ novelId }),
      })
      if (res.ok) {
        const detail: FavoriteChangedDetail = { novelId, delta: favorited ? -1 : 1 }
        window.dispatchEvent(new CustomEvent(FAVORITE_CHANGED_EVENT, { detail }))
        setFavorited((prev) => !prev)
      }
    } finally {
      setLoading(false)
    }
  }

  if (!isSignedIn) {
    return (
      <SignInButton mode="modal">
        <button className={styles.btn}>{t('addFavorite')}</button>
      </SignInButton>
    )
  }

  return (
    <button
      onClick={toggle}
      disabled={loading}
      className={favorited ? styles.btnActive : styles.btn}
    >
      {loading ? '…' : favorited ? t('favorited') : t('addFavorite')}
    </button>
  )
}
