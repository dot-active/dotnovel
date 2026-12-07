import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import CardGallery from './CardGallery'
import styles from './page.module.css'

// 图片放在 public/cards/hongloumeng/，文件名为 01.webp、02.webp…
// 顺序对应文件编号；新增图片时在末尾加名字。
const NAMES =
  '贾宝玉 林黛玉 薛宝钗 王熙凤 贾母 王夫人 贾政 贾琏 史湘云 妙玉 贾探春 贾迎春 贾惜春 李纨 秦可卿 贾元春 薛蟠 刘姥姥 袭人 晴雯 平儿 紫鹃 香菱 赵姨娘 贾环 薛姨妈 贾赦 邢夫人 柳湘莲 贾雨村'.split(
    ' ',
  )

const CARDS = NAMES.map((name, i) => ({
  name,
  src: `/cards/hongloumeng/${String(i + 1).padStart(2, '0')}.webp`,
}))

export const metadata: Metadata = { title: '红楼梦人物图' }

export default function CardsPage({ params: { locale } }: { params: { locale: string } }) {
  setRequestLocale(locale)
  return (
    <article className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>红楼梦人物图</h1>
        <p className={styles.sub}>共 {CARDS.length} 张，点击看大图，可用左右方向键切换</p>
      </header>
      <CardGallery cards={CARDS} />
    </article>
  )
}
