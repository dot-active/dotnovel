'use client'

import { useState, useTransition } from 'react'
import { clearAllCaches } from '@/lib/actions/admin'
import styles from '../layout.module.css'

export default function ClearCacheButton() {
  const [isPending, startTransition] = useTransition()
  const [status, setStatus] = useState<'idle' | 'done' | 'error'>('idle')

  const handleClick = () => {
    if (!confirm('清除全站页面缓存？之后各页面首次访问会稍慢一些。')) return
    setStatus('idle')
    startTransition(async () => {
      try {
        await clearAllCaches()
        setStatus('done')
        setTimeout(() => setStatus('idle'), 3000)
      } catch {
        setStatus('error')
      }
    })
  }

  return (
    <button onClick={handleClick} disabled={isPending} className={styles.cacheBtn} title="直接改数据库后，点这里让网站显示最新内容">
      {isPending ? '清除中…' : status === 'done' ? '✓ 已清除' : status === 'error' ? '清除失败' : '清除缓存'}
    </button>
  )
}
