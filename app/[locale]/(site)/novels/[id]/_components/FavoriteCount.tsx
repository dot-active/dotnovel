'use client'

import { useEffect, useState } from 'react'
import { formatCount } from '@/lib/formatCount'

export const FAVORITE_CHANGED_EVENT = 'novel-favorite-changed'
export type FavoriteChangedDetail = { novelId: string; delta: 1 | -1 }

/**
 * Favorite counter on the (static) novel page. The page itself is refreshed in
 * the background after a favorite changes; this applies the change right away
 * for the visitor who clicked.
 */
export default function FavoriteCount({ novelId, initial }: { novelId: string; initial: number }) {
  const [count, setCount] = useState(initial)

  useEffect(() => {
    function onChange(e: Event) {
      const detail = (e as CustomEvent<FavoriteChangedDetail>).detail
      if (detail?.novelId === novelId) setCount((n) => Math.max(0, n + detail.delta))
    }
    window.addEventListener(FAVORITE_CHANGED_EVENT, onChange)
    return () => window.removeEventListener(FAVORITE_CHANGED_EVENT, onChange)
  }, [novelId])

  return <>{formatCount(count)}</>
}
