import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AtSign, Mail, MessageSquare, PinOff, Search, X } from 'lucide-react'
import { api } from '../api'
import { useAuth, useToast } from '../context'
import { Avatar, Modal, Spinner, roleLabel } from '../ui'

/* Chat pop-ups: option menus, the card shown when pointing at a person, search and pinned messages, forwarding. */

/** Something small floating next to `anchor` (a rectangle on screen), kept inside the window. */
export function Floating({ anchor, align = 'start', onClose, className = '', children, ...rest }) {
  const box = useRef(null)
  const [at, setAt] = useState(null)
  const close = useRef(onClose)
  close.current = onClose

  useLayoutEffect(() => {
    const el = box.current
    const place = () => {
      const { offsetWidth: w, offsetHeight: h } = el
      const below = anchor.bottom + 6
      const top = below + h <= window.innerHeight - 8 ? below : Math.max(8, anchor.top - h - 6)
      const left = align === 'end' ? anchor.right - w : anchor.left
      setAt({ top: Math.min(top, Math.max(8, window.innerHeight - h - 8)), left: Math.max(8, Math.min(left, window.innerWidth - w - 8)) })
    }
    place()
    const watch = new ResizeObserver(place) // the content may still be loading
    watch.observe(el)
    return () => watch.disconnect()
  }, [anchor, align])

  useEffect(() => {
    const away = (e) => !box.current?.contains(e.target) && close.current()
    // A list still settling after a tap must not close what the tap just opened.
    const openedAt = Date.now()
    const onScroll = (e) => Date.now() - openedAt > 300 && away(e)
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      close.current()
    }
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])

  const stop = (e) => e.stopPropagation() // events in a portal still reach the React parent
  return createPortal(
    <div ref={box} className={`floating ${className}`} style={at || { top: 0, left: 0, visibility: 'hidden' }} onClick={stop} onMouseDown={stop} onKeyDown={stop} {...rest}>
      {children}
    </div>,
    document.body,
  )
}

/** A list of options. `items`: { label, icon, onClick, danger, touch } — falsy items are left out. */
export function OptionsMenu({ anchor, items, label, onClose, children }) {
  const list = useRef(null)
  useEffect(() => {
    const cameFrom = document.activeElement
    list.current?.querySelector('[role=menuitem]')?.focus({ preventScroll: true })
    return () => cameFrom?.isConnected && document.activeElement === document.body && cameFrom.focus?.({ preventScroll: true })
  }, [])
  const onKeyDown = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const all = [...list.current.querySelectorAll('[role=menuitem]')].filter((el) => el.offsetParent)
    const next = all.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1)
    all[(next + all.length) % all.length]?.focus()
  }
  return (
    <Floating anchor={anchor} align="end" onClose={onClose} className="options-menu">
      {children}
      <div ref={list} role="menu" aria-label={label} onKeyDown={onKeyDown}>
        {items.filter(Boolean).map(({ label: text, icon: Icon, onClick, danger, touch }) => (
          <button key={text} type="button" role="menuitem" className={`${danger ? 'danger' : ''} ${touch ? 'touch-only' : ''}`} onClick={() => { onClose(); onClick() }}>
            <Icon size={15} /> {text}
          </button>
        ))}
      </div>
    </Floating>
  )
}

/** What the person card needs from the chat around it: { online, onMessage, onMention }. */
export const ChatPeople = createContext({ online: new Set() })

const cards = new Map() // userId -> { at, data }: pointing at the same person again is instant

function PersonCard({ person, onDone }) {
  const { user } = useAuth()
  const { online, onMessage, onMention } = useContext(ChatPeople)
  const cached = cards.get(person.id)
  const [data, setData] = useState(cached?.data || null)
  useEffect(() => {
    if (cached && Date.now() - cached.at < 60000) return undefined
    let gone = false
    api(`/chat/people/${person.id}`)
      .then((row) => {
        cards.set(person.id, { at: Date.now(), data: row })
        if (!gone) setData(row)
      })
      .catch(() => {})
    return () => { gone = true }
  }, [person.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const isMe = person.id === user.id
  const isOnline = isMe || online.has(person.id)
  const projects = data?.projects || []
  return (
    <>
      <div className="person-top">
        <Avatar user={data || person} size={48} title="" />
        <div className="grow">
          <b>{person.full_name}{isMe && <span className="faint"> (you)</span>}</b>
          <div className="small faint">@{person.username}{data && <> · {roleLabel(data.role)}</>}</div>
          <div className={`person-status ${isOnline ? 'on' : ''}`}><i /> {data?.active === false ? 'Account disabled' : isOnline ? 'Online' : 'Offline'}</div>
        </div>
      </div>
      {data?.email && <a className="person-line" href={`mailto:${data.email}`}><Mail size={14} /> <span className="truncate">{data.email}</span></a>}
      {projects.length > 0 && (
        <div className="person-projects">
          <span className="small faint">{isMe ? 'Your projects' : 'Projects you share'}</span>
          <div className="row wrap" style={{ gap: 5 }}>
            {projects.slice(0, 4).map((p) => <span key={p.id} className="person-project"><i style={{ background: p.color }} /> <span className="truncate">{p.name}</span></span>)}
            {projects.length > 4 && <span className="person-project">+{projects.length - 4}</span>}
          </div>
        </div>
      )}
      {!isMe && data?.active !== false && (onMessage || onMention) && (
        <div className="person-actions">
          {onMessage && <button type="button" className="btn btn-sm btn-primary" onClick={() => { onDone(); onMessage(person) }}><MessageSquare size={14} /> Message</button>}
          {onMention && <button type="button" className="btn btn-sm" onClick={() => { onDone(); onMention(person) }}><AtSign size={14} /> Mention</button>}
        </div>
      )}
    </>
  )
}

/** Shows someone's details when pointing at `children`; tapping or pressing Enter works too, unless `hoverOnly`. */
export function PersonHover({ person, children, hoverOnly = false, className = '' }) {
  const [anchor, setAnchor] = useState(null)
  const spot = useRef(null)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  if (!person) return children
  const later = (fn, ms) => { clearTimeout(timer.current); timer.current = setTimeout(fn, ms) }
  const show = () => spot.current && setAnchor(spot.current.getBoundingClientRect())
  const hide = () => setAnchor(null)
  const mouse = (fn) => (e) => e.pointerType === 'mouse' && fn()
  const tap = hoverOnly ? {} : {
    role: 'button',
    tabIndex: 0,
    'aria-label': `Details of ${person.full_name}`,
    onClick: (e) => { e.stopPropagation(); clearTimeout(timer.current); show() },
    onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show() } },
  }
  return (
    <>
      <span ref={spot} className={`person-hover ${className}`} onPointerEnter={mouse(() => later(show, 300))} onPointerLeave={mouse(() => later(hide, 200))} {...tap}>
        {children}
      </span>
      {anchor && (
        <Floating
          anchor={anchor} onClose={hide} className="person-card" role="dialog" aria-label={person.full_name}
          onPointerEnter={(e) => { e.stopPropagation(); clearTimeout(timer.current) }}
          onPointerLeave={mouse(() => later(hide, 200))}
        >
          <PersonCard person={person} onDone={hide} />
        </Floating>
      )}
    </>
  )
}

/** Under the chat header: search this chat, or the messages pinned in it. Choosing one jumps to it. */
export function MessagePanel({ mode, conv, pinned, stamp, onJump, onUnpin, onClose }) {
  const [query, setQuery] = useState('')
  const [found, setFound] = useState(null)
  const term = query.trim()
  useEffect(() => {
    if (mode !== 'search') return undefined
    setFound(null)
    if (!term) return undefined
    let gone = false
    const timer = setTimeout(() => {
      api(`/chat/conversations/${conv.id}/search?q=${encodeURIComponent(term)}`).then((rows) => !gone && setFound(rows)).catch(() => !gone && setFound([]))
    }, 250)
    return () => { gone = true; clearTimeout(timer) }
  }, [mode, term, conv.id])
  const rows = mode === 'search' ? found : pinned
  return (
    <div className="chat-panel" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="row">
        {mode === 'search' ? (
          <div className="input-icon grow"><Search size={15} /><input className="input input-sm" autoFocus value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} placeholder="Search this chat…" aria-label="Search this chat" /></div>
        ) : <b className="grow">Pinned messages</b>}
        <button className="btn btn-icon btn-sm btn-ghost" onClick={onClose} aria-label="Close"><X size={15} /></button>
      </div>
      {mode === 'search' && term && !found && <Spinner />}
      {rows && rows.length === 0 && <p className="muted small">{mode === 'search' ? 'No messages match.' : 'Nothing is pinned. Pin a message from its options.'}</p>}
      {rows?.length > 0 && (
        <div className="chat-panel-list">
          {rows.map((m) => (
            <div className="chat-panel-row" key={m.id}>
              <button type="button" onClick={() => onJump(m.id)}>
                <span className="small faint"><b>{m.sender?.full_name || 'Deleted user'}</b> · {stamp(m.created_at)}</span>
                <span className="chat-panel-text">{m.body || 'Photo'}</span>
              </button>
              {mode === 'pinned' && <button type="button" className="btn btn-icon btn-sm btn-ghost" onClick={() => onUnpin(m)} aria-label="Unpin message" title="Unpin message"><PinOff size={14} /></button>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Choose the chats and people a message is forwarded to. */
export function ForwardModal({ message, conversations, people, onClose, onSent }) {
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState([])
  const [busy, setBusy] = useState(false)
  const term = query.trim().toLowerCase()
  const groups = conversations.filter((c) => c.kind === 'group').map((c) => ({ key: `c${c.id}`, name: c.title, hint: `${c.members.length} members` }))
  const direct = people.map((p) => ({ key: `u${p.id}`, name: p.full_name, hint: `@${p.username}`, person: p }))
  const shown = [...groups, ...direct].filter((o) => !term || `${o.name} ${o.hint}`.toLowerCase().includes(term))
  const pick = (kind) => chosen.filter((k) => k[0] === kind).map((k) => Number(k.slice(1)))
  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await api(`/chat/messages/${message.id}/forward`, { method: 'POST', body: { conversation_ids: pick('c'), user_ids: pick('u') } })
      toast('Message forwarded')
      onSent()
      onClose()
    } catch (err) {
      toast(err.message, 'error')
      setBusy(false)
    }
  }
  return (
    <Modal title="Forward message" onClose={onClose} size="sm">
      <form onSubmit={submit}>
        <div className="modal-body">
          <div className="forward-preview"><b>{message.sender?.full_name}</b><span>{message.body || 'Photo'}</span></div>
          <div className="input-icon"><Search size={15} /><input className="input" placeholder="Search people and groups…" aria-label="Search people and groups" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus /></div>
          <div className="check-list" style={{ maxHeight: 320 }}>
            {shown.length === 0 && <span className="muted small" style={{ padding: 8 }}>No one matches that search.</span>}
            {shown.map((o) => (
              <label className="check-item" key={o.key}>
                <input type="checkbox" checked={chosen.includes(o.key)} onChange={() => setChosen((list) => (list.includes(o.key) ? list.filter((k) => k !== o.key) : [...list, o.key]))} />
                {o.person && <Avatar user={o.person} size={24} />}
                <span className="grow">{o.name}</span>
                <span className="faint small">{o.hint}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !chosen.length}>{busy ? <Spinner /> : `Forward${chosen.length ? ` (${chosen.length})` : ''}`}</button>
        </div>
      </form>
    </Modal>
  )
}
