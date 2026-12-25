import { useEffect, useRef, useState } from 'react'
import { Download, Eye, File, FileArchive, FileImage, FileSpreadsheet, FileText, Paperclip, Presentation, Trash2, Upload } from 'lucide-react'
import { api, getToken, notifyChanged } from '../api'
import { useAuth, useConfirm, useToast } from '../context'
import { Spinner, timeAgo } from '../ui'

/* Documents attached to an issue or a feature. Files are private: they are fetched with the
 * person's sign-in and handed to the browser, never linked directly. No <form> here, because the
 * feature dialog is already one. */

const MAX = 20 * 1024 * 1024
const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.txt,.csv,.md,.log,.json,.png,.jpg,.jpeg,.gif,.webp,.zip'

export function fileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function iconFor(a) {
  const t = a.content_type
  if (t.startsWith('image/')) return FileImage
  if (t === 'application/pdf' || t.startsWith('text/') || t.includes('word') || t.includes('opendocument.text')) return FileText
  if (t.includes('sheet') || t.includes('excel') || t === 'text/csv') return FileSpreadsheet
  if (t.includes('presentation') || t.includes('powerpoint')) return Presentation
  if (t === 'application/zip') return FileArchive
  return File
}

async function fetchBlob(a) {
  const res = await fetch(`/api/attachments/${a.id}/download`, { headers: { Authorization: `Bearer ${getToken()}` } })
  if (!res.ok) throw new Error('Could not download the file')
  return res.blob()
}

export default function Attachments({ kind, itemId, canEdit, canManage }) {
  const { user } = useAuth()
  const toast = useToast()
  const confirm = useConfirm()
  const [items, setItems] = useState(null)
  const [busy, setBusy] = useState('')
  const [dragging, setDragging] = useState(false)
  const input = useRef(null)

  const load = () => api(`/${kind}/${itemId}/attachments`).then(setItems).catch(() => setItems([]))
  useEffect(() => {
    load()
  }, [kind, itemId]) // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (files) => {
    for (const file of files) {
      if (file.size > MAX) {
        toast(`${file.name} is larger than 20 MB`, 'error')
        continue
      }
      setBusy(file.name)
      try {
        const res = await fetch(`/api/${kind}/${itemId}/attachments?name=${encodeURIComponent(file.name)}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/octet-stream' },
          body: file,
        })
        if (!res.ok) {
          const detail = (await res.json().catch(() => ({}))).detail
          throw new Error(typeof detail === 'string' ? detail : `Could not attach ${file.name}`)
        }
      } catch (err) {
        toast(err.message, 'error')
      }
    }
    setBusy('')
    await load()
    notifyChanged()
  }

  const download = async (a) => {
    try {
      const url = URL.createObjectURL(await fetchBlob(a))
      const link = document.createElement('a')
      link.href = url
      link.download = a.filename
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  // PDFs and pictures can be looked at straight away in a new tab.
  const view = async (a) => {
    const tab = window.open('', '_blank')
    try {
      const blob = await fetchBlob(a)
      const url = URL.createObjectURL(new Blob([blob], { type: a.content_type }))
      if (tab) tab.location.href = url
      else window.location.href = url
      setTimeout(() => URL.revokeObjectURL(url), 60000)
    } catch (err) {
      tab?.close()
      toast(err.message, 'error')
    }
  }

  const remove = async (a) => {
    if (!(await confirm({ title: `Remove ${a.filename}?`, message: 'The file is deleted for everyone.', confirmLabel: 'Remove', danger: true }))) return
    try {
      await api(`/attachments/${a.id}`, { method: 'DELETE' })
      await load()
      notifyChanged()
    } catch (err) {
      toast(err.message, 'error')
    }
  }

  const viewable = (a) => a.content_type === 'application/pdf' || a.content_type.startsWith('image/')

  return (
    <div
      className={`attachments ${dragging ? 'dragging' : ''}`}
      onDragOver={(e) => { if (canEdit) { e.preventDefault(); setDragging(true) } }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { if (!canEdit) return; e.preventDefault(); setDragging(false); send([...e.dataTransfer.files]) }}
    >
      <div className="row between" style={{ marginBottom: 6 }}>
        <div className="section-title" style={{ margin: 0 }}><Paperclip size={13} style={{ verticalAlign: -2 }} /> Attachments{items?.length ? ` · ${items.length}` : ''}</div>
        {canEdit && (
          <button type="button" className="btn btn-sm" onClick={() => input.current?.click()} disabled={Boolean(busy)}>
            {busy ? <Spinner /> : <Upload size={13} />} Attach files
          </button>
        )}
        <input ref={input} type="file" multiple hidden accept={ACCEPT} onChange={(e) => { send([...e.target.files]); e.target.value = '' }} aria-label="Choose files to attach" />
      </div>
      {items === null ? <Spinner /> : items.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>{canEdit ? 'No files yet. Drop files here or use Attach files (PDF, Word, Excel, PowerPoint, text, ZIP or images, up to 20 MB).' : 'No files attached.'}</p>
      ) : (
        <div className="attachment-list">
          {items.map((a) => {
            const Icon = iconFor(a)
            return (
              <div className="attachment" key={a.id}>
                <Icon size={18} className="attachment-icon" />
                {/* Links rather than buttons: the issue dialog disables its buttons for viewers, who may still read files. */}
                <a href="#" role="button" className="attachment-name" onClick={(e) => { e.preventDefault(); if (viewable(a)) view(a); else download(a) }} title={viewable(a) ? 'Open' : 'Download'}>
                  <span className="truncate">{a.filename}</span>
                  <span className="faint small">{fileSize(a.size)} · {a.uploaded_by?.full_name || 'someone'} · {timeAgo(a.created_at)}</span>
                </a>
                {viewable(a) && <a href="#" role="button" className="btn btn-ghost btn-icon btn-sm" onClick={(e) => { e.preventDefault(); view(a) }} aria-label={`Open ${a.filename}`} title="Open"><Eye size={14} /></a>}
                <a href="#" role="button" className="btn btn-ghost btn-icon btn-sm" onClick={(e) => { e.preventDefault(); download(a) }} aria-label={`Download ${a.filename}`} title="Download"><Download size={14} /></a>
                {(a.uploaded_by?.id === user.id || canManage) && canEdit && (
                  <button type="button" className="btn btn-ghost btn-icon btn-sm danger-text" onClick={() => remove(a)} aria-label={`Remove ${a.filename}`} title="Remove"><Trash2 size={14} /></button>
                )}
              </div>
            )
          })}
        </div>
      )}
      {busy && <div className="faint small" style={{ marginTop: 6 }}>Uploading {busy}…</div>}
    </div>
  )
}
