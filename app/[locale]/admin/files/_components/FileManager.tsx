'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import styles from '../page.module.css'

interface FileItem {
  key: string
  name: string
  size: number
  lastModified: string | null
  url: string
  usedBy: string[]
}

interface Listing {
  prefix: string
  folders: string[]
  files: FileItem[]
  nextCursor: string | null
}

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|svg)$/i

function formatSize(n: number) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

function formatDate(iso: string | null) {
  return iso ? new Date(iso).toLocaleString('zh-CN', { hour12: false }) : '—'
}

export default function FileManager() {
  const [prefix, setPrefix] = useState('')
  const [folders, setFolders] = useState<string[]>([])
  const [files, setFiles] = useState<FileItem[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [preview, setPreview] = useState<FileItem | null>(null)
  const [newFolder, setNewFolder] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  const load = useCallback(async (p: string, cursor?: string) => {
    setLoading(true)
    setError(null)
    try {
      const qs = new URLSearchParams({ prefix: p })
      if (cursor) qs.set('cursor', cursor)
      const res = await fetch(`/api/admin/files?${qs}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? '加载失败')
      const listing = data as Listing
      if (cursor) {
        setFiles((prev) => [...prev, ...listing.files])
        setFolders((prev) => [...prev, ...listing.folders])
      } else {
        setFiles(listing.files)
        setFolders(listing.folders)
        setSelected(new Set())
      }
      setNextCursor(listing.nextCursor)
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load(prefix)
  }, [prefix, load])

  const goTo = (p: string) => {
    setNotice(null)
    setPrefix(p)
  }

  const crumbs = prefix.split('/').filter(Boolean)

  const upload = async (list: FileList | null) => {
    if (!list || list.length === 0) return
    setBusy(true)
    setError(null)
    setNotice(null)
    const done: string[] = []
    const failed: string[] = []
    for (const file of Array.from(list)) {
      const send = async (overwrite: boolean) => {
        const fd = new FormData()
        fd.set('file', file)
        fd.set('prefix', prefix)
        if (overwrite) fd.set('overwrite', '1')
        const res = await fetch('/api/admin/files', { method: 'POST', body: fd })
        return { res, data: await res.json().catch(() => ({})) }
      }
      let { res, data } = await send(false)
      if (res.status === 409 && confirm(`${file.name} 已存在，是否覆盖？`)) {
        ;({ res, data } = await send(true))
      }
      if (res.ok) done.push(file.name)
      else failed.push(`${file.name}（${data.error ?? res.status}）`)
    }
    if (fileInput.current) fileInput.current.value = ''
    setBusy(false)
    if (done.length) setNotice(`已上传 ${done.length} 个文件`)
    if (failed.length) setError(`上传失败：${failed.join('，')}`)
    load(prefix)
  }

  const remove = async (keys: string[]) => {
    if (keys.length === 0) return
    const inUse = files.filter((f) => keys.includes(f.key) && f.usedBy.length > 0)
    const warn = inUse.length
      ? `\n\n注意：其中 ${inUse.length} 个文件正在被小说/角色卡使用，删除后图片会失效！`
      : ''
    if (!confirm(`确定删除 ${keys.length} 个文件？此操作不可恢复。${warn}`)) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const res = await fetch('/api/admin/files', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keys }),
      })
      const data = await res.json()
      if (!res.ok && res.status !== 207) throw new Error(data.error ?? '删除失败')
      setNotice(`已删除 ${data.deleted} 个文件`)
      if (data.errors?.length) setError(`部分删除失败：${data.errors.map((e: { key: string }) => e.key).join('，')}`)
      if (preview && keys.includes(preview.key)) setPreview(null)
      load(prefix)
    } catch (e) {
      setError(e instanceof Error ? e.message : '删除失败')
    } finally {
      setBusy(false)
    }
  }

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const allSelected = files.length > 0 && files.every((f) => selected.has(f.key))

  const createFolder = (e: React.FormEvent) => {
    e.preventDefault()
    const name = newFolder.trim().replace(/^\/+|\/+$/g, '')
    if (!name || name.split('/').some((s) => !s || s === '.' || s === '..')) return
    setNewFolder('')
    // R2 has no real folders — the folder exists once a file is uploaded into it.
    goTo(`${prefix}${name}/`)
  }

  return (
    <div>
      <div className={styles.toolbar}>
        <nav className={styles.breadcrumbs}>
          <button className={styles.crumb} onClick={() => goTo('')}>根目录</button>
          {crumbs.map((c, i) => (
            <span key={i}>
              <span className={styles.sep}>/</span>
              <button className={styles.crumb} onClick={() => goTo(crumbs.slice(0, i + 1).join('/') + '/')}>
                {c}
              </button>
            </span>
          ))}
        </nav>

        <div className={styles.actions}>
          <form onSubmit={createFolder} className={styles.folderForm}>
            <input
              value={newFolder}
              onChange={(e) => setNewFolder(e.target.value)}
              placeholder="进入/新建子目录"
              className={styles.input}
            />
            <button type="submit" className="admin-btn" disabled={!newFolder.trim()}>前往</button>
          </form>
          <button className="admin-btn" onClick={() => load(prefix)} disabled={loading || busy}>刷新</button>
          <button
            className="admin-btn admin-btn--danger"
            disabled={busy || selected.size === 0}
            onClick={() => remove(Array.from(selected))}
          >
            删除所选（{selected.size}）
          </button>
          <button className={styles.btnPrimary} disabled={busy} onClick={() => fileInput.current?.click()}>
            {busy ? '处理中…' : '上传文件'}
          </button>
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => upload(e.target.files)}
          />
        </div>
      </div>

      {error && <p className={styles.error}>{error}</p>}
      {notice && <p className={styles.notice}>{notice}</p>}

      <div className={styles.layout}>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th className={styles.colCheck}>
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={() =>
                      setSelected(allSelected ? new Set() : new Set(files.map((f) => f.key)))
                    }
                  />
                </th>
                <th>名称</th>
                <th>大小</th>
                <th>修改时间</th>
                <th>引用</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {prefix && (
                <tr>
                  <td />
                  <td colSpan={5}>
                    <button
                      className={styles.folderLink}
                      onClick={() => goTo(crumbs.slice(0, -1).map((c) => c + '/').join(''))}
                    >
                      ↑ 上一级
                    </button>
                  </td>
                </tr>
              )}
              {folders.map((f) => (
                <tr key={f}>
                  <td />
                  <td colSpan={5}>
                    <button className={styles.folderLink} onClick={() => goTo(f)}>
                      📁 {f.slice(prefix.length)}
                    </button>
                  </td>
                </tr>
              ))}
              {files.map((f) => (
                <tr key={f.key} className={preview?.key === f.key ? styles.rowActive : undefined}>
                  <td className={styles.colCheck}>
                    <input type="checkbox" checked={selected.has(f.key)} onChange={() => toggle(f.key)} />
                  </td>
                  <td>
                    <button className={styles.fileName} onClick={() => setPreview(f)} title={f.key}>
                      {IMAGE_EXT.test(f.name) && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={f.url} alt="" className={styles.thumb} loading="lazy" />
                      )}
                      <span>{f.name}</span>
                    </button>
                  </td>
                  <td className={styles.nowrap}>{formatSize(f.size)}</td>
                  <td className={styles.nowrap}>{formatDate(f.lastModified)}</td>
                  <td>
                    {f.usedBy.length > 0 ? (
                      <span className="admin-status admin-status--success" title={f.usedBy.join('\n')}>
                        使用中（{f.usedBy.length}）
                      </span>
                    ) : (
                      <span className="admin-status admin-status--muted">未引用</span>
                    )}
                  </td>
                  <td className={styles.nowrap}>
                    <a href={f.url} target="_blank" rel="noreferrer" className="admin-btn">打开</a>{' '}
                    <button className="admin-btn admin-btn--danger" disabled={busy} onClick={() => remove([f.key])}>
                      删除
                    </button>
                  </td>
                </tr>
              ))}
              {!loading && folders.length === 0 && files.length === 0 && (
                <tr>
                  <td colSpan={6} className={styles.empty}>此目录为空</td>
                </tr>
              )}
              {loading && (
                <tr>
                  <td colSpan={6} className={styles.empty}>加载中…</td>
                </tr>
              )}
            </tbody>
          </table>
          {nextCursor && !loading && (
            <button className={`admin-btn ${styles.more}`} onClick={() => load(prefix, nextCursor)}>
              加载更多
            </button>
          )}
        </div>

        {preview && (
          <aside className={styles.preview}>
            <div className={styles.previewHead}>
              <strong>预览</strong>
              <button className="admin-btn admin-btn--cancel" onClick={() => setPreview(null)}>关闭</button>
            </div>
            {IMAGE_EXT.test(preview.name) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview.url} alt={preview.name} className={styles.previewImg} />
            ) : (
              <p className={styles.empty}>无法预览此类型文件</p>
            )}
            <dl className={styles.meta}>
              <dt>Key</dt>
              <dd>{preview.key}</dd>
              <dt>URL</dt>
              <dd>
                <input readOnly value={preview.url} className={styles.input} onFocus={(e) => e.target.select()} />
              </dd>
              <dt>大小</dt>
              <dd>{formatSize(preview.size)}</dd>
              <dt>修改时间</dt>
              <dd>{formatDate(preview.lastModified)}</dd>
              {preview.usedBy.length > 0 && (
                <>
                  <dt>被引用</dt>
                  <dd>{preview.usedBy.map((u) => <div key={u}>{u}</div>)}</dd>
                </>
              )}
            </dl>
          </aside>
        )}
      </div>
    </div>
  )
}
