import { routing } from '@/i18n/routing'
import { cormorant } from '../fonts'
import styles from './layout.module.css'

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang={routing.defaultLocale} className={cormorant.variable}>
      <body>
        <div className={styles.wrapper}>{children}</div>
      </body>
    </html>
  )
}
