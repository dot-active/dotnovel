'use client'

import { useRef, useState } from 'react'
import styles from './page.module.css'

type Card = { name: string; src: string }

export default function CardGallery({ cards }: { cards: Card[] }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [cur, setCur] = useState(0)
  const show = (i: number) => setCur((i + cards.length) % cards.length)

  return (
    <>
      <div className={styles.grid}>
        {cards.map((c, i) => (
          <button
            key={c.src}
            className={styles.card}
            onClick={() => {
              show(i)
              dialog.current?.showModal()
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={c.src} alt="" width={800} height={800} loading="lazy" />
            <span className={styles.name}>{c.name}</span>
          </button>
        ))}
      </div>
      <dialog
        ref={dialog}
        className={styles.view}
        aria-label="查看大图"
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') show(cur - 1)
          if (e.key === 'ArrowRight') show(cur + 1)
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={styles.big} src={cards[cur].src} alt={cards[cur].name} />
        <div className={styles.bar}>
          <button onClick={() => show(cur - 1)}>上一张</button>
          <span className={styles.cap} aria-live="polite">
            {cards[cur].name}
          </span>
          <button onClick={() => show(cur + 1)}>下一张</button>
          <button onClick={() => dialog.current?.close()}>关闭</button>
        </div>
      </dialog>
    </>
  )
}
