import { setRequestLocale } from 'next-intl/server'
import FileManager from './_components/FileManager'

export default function AdminFilesPage({
  params: { locale },
}: {
  params: { locale: string }
}) {
  setRequestLocale(locale)

  return (
    <div>
      <h1 className="admin-title">文件管理</h1>
      <p style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)', marginBottom: 16 }}>
        Cloudflare R2 存储桶：书封在 <code>covers/</code>，角色卡图片在 <code>cards/</code>。
      </p>
      <FileManager />
    </div>
  )
}
