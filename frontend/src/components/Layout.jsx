import { useEffect, useRef, useState, useCallback } from 'react'
import { Link, NavLink, Outlet, useLocation, useSearchParams, useNavigate } from 'react-router-dom'
import {
  CalendarDays,
  Briefcase,
  LifeBuoy,
  Megaphone,
  X,
  Building2,
  CreditCard,
  Settings2,
  Check,
  Clock,
  Gauge,
  Trash2,
  Command,
  PanelLeftClose,
  PanelLeftOpen,
  FolderKanban,
  GanttChart,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Bot,
  Menu,
  Plus,
  MessagesSquare,
  Search,
  Users,
} from 'lucide-react'
import { api, onChanged } from '../api'
import { useAuth, useToast } from '../context'
import { Avatar, ProjectIcon, ProjectStatusBadge, StatusBadge, TypeIcon, roleLabel, useOpenIssue } from '../ui'
import ThemeToggle from './ThemeToggle'
import IssueModal from './IssueModal'
import IssueForm from './IssueForm'
import NotificationBell from './NotificationBell'
import CommandPalette from './CommandPalette'
import Assistant from './Assistant'
import { onRealtime } from '../realtime'
import { LicenseBanner } from './License'
import { setLocale, useT } from '../i18n'

function GlobalSearch() {
  const navigate = useNavigate()
  const t = useT()
  const [query, setQuery] = useState('')
  const [projects, setProjects] = useState(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const boxRef = useRef(null)
  const openIssue = useOpenIssue()
  const [issues, setIssues] = useState([])

  // The project list is small, so it is loaded once and filtered as you type.
  const load = () => api('/projects').then(setProjects).catch(() => setProjects([]))
  useEffect(() => onChanged(() => projects && load()), [projects]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onClick = (e) => !boxRef.current?.contains(e.target) && setOpen(false)
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [])

  const term = query.trim().toLowerCase()
  useEffect(() => {
    setIssues([])
    if (term.length < 2) return undefined
    let stale = false
    const timer = setTimeout(() => {
      api(`/issues?limit=6&q=${encodeURIComponent(term)}`).then((rows) => !stale && setIssues(rows)).catch(() => {})
    }, 180)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [term])

  const found = term && projects
    ? projects
        .filter((p) => `${p.name} ${p.key} ${p.description} ${p.owner?.full_name || ''}`.toLowerCase().includes(term))
        .sort((a, b) => (b.name.toLowerCase().startsWith(term) || b.key.toLowerCase() === term) - (a.name.toLowerCase().startsWith(term) || a.key.toLowerCase() === term))
        .slice(0, 5)
    : null
  const results = found && [...found.map((project) => ({ project })), ...issues.map((issue) => ({ issue }))]

  const go = ({ project, issue }) => {
    if (issue) openIssue(issue.id)
    else navigate(`/projects/${project.id}`)
    setOpen(false)
    setQuery('')
  }

  const onKeyDown = (e) => {
    if (e.key === 'Escape') return setOpen(false)
    if (!results?.length) return
    if (e.key === 'ArrowDown') return e.preventDefault(), setActive((n) => (n + 1) % results.length)
    if (e.key === 'ArrowUp') return e.preventDefault(), setActive((n) => (n - 1 + results.length) % results.length)
    if (e.key === 'Enter') go(results[Math.min(active, results.length - 1)])
  }

  return (
    <div className="search" ref={boxRef}>
      <div className="input-icon">
        <Search size={15} />
        <input
          className="input input-sm"
          placeholder={t('top.search')}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
            setOpen(true)
            if (!projects) load()
          }}
          onFocus={() => {
            setOpen(true)
            if (!projects) load()
          }}
          onKeyDown={onKeyDown}
          aria-label="Search projects and issues"
        />
      </div>
      {open && term && (
        <div className="search-results">
          {!results ? (
            <div className="muted small" style={{ padding: 10 }}>Searching…</div>
          ) : results.length === 0 ? (
            <div className="muted small" style={{ padding: 10 }}>No projects or issues match “{query.trim()}”.</div>
          ) : (
            results.map((r, n) => (
              <button key={r.issue ? `i${r.issue.id}` : `p${r.project.id}`} className="search-item" style={n === active ? { background: 'var(--surface-2)' } : undefined} onMouseEnter={() => setActive(n)} onClick={() => go(r)}>
                {r.issue ? <TypeIcon type={r.issue.type} /> : <ProjectIcon project={r.project} size={26} />}
                <span className="grow truncate">
                  <span style={{ fontWeight: 600 }}>{r.issue ? r.issue.title : r.project.name}</span>{' '}
                  <span className="faint small">{r.issue ? r.issue.key : `${r.project.key}${r.project.owner ? ` · ${r.project.owner.full_name}` : ''}`}</span>
                </span>
                {r.issue ? <StatusBadge issue={r.issue} /> : <ProjectStatusBadge status={r.project.status} />}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}

export default function Layout() {
  const { user, logout } = useAuth()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const [pendingResets, setPendingResets] = useState(0)
  const [pendingLicenses, setPendingLicenses] = useState(0)
  const [menuOpen, setMenuOpen] = useState(false)
  const [chatUnread, setChatUnread] = useState(0)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const toast = useToast()
  const [creatingIn, setCreatingIn] = useState(null)
  const readOnly = Boolean(user.org?.read_only)
  // Create an issue from any page; inside a project, that project is already chosen.
  // Chat passes the text to start from: { title, description }.
  const [issueDraft, setIssueDraft] = useState(null)
  const startIssue = useCallback(async (event) => {
    try {
      const rows = (await api('/projects')).filter((p) => p.can_edit && p.status !== 'archived')
      if (rows.length === 0) toast('Create or join a project first, then you can add issues to it.', 'info')
      else {
        setIssueDraft(event?.detail?.title ? event.detail : null)
        setCreatingIn(rows)
      }
    } catch (err) {
      toast(err.message, 'error')
    }
  }, [toast])
  useEffect(() => {
    if (readOnly) return undefined
    window.addEventListener('pm:new-issue', startIssue)
    return () => window.removeEventListener('pm:new-issue', startIssue)
  }, [startIssue, readOnly])
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('pm_sidebar') === 'collapsed'
    } catch {
      return false
    }
  })
  const toggleSidebar = useCallback(() => {
    setCollapsed((value) => {
      try {
        localStorage.setItem('pm_sidebar', value ? 'open' : 'collapsed')
      } catch {
        /* ignore */
      }
      return !value
    })
  }, [])
  const isAdmin = user.role === 'admin'
  const mod = user.org?.modules || {}
  const t = useT()

  // Language and time zone: the person's own choice, else the workspace's time zone.
  const prefs = user.preferences || {}
  useEffect(() => {
    // Without a saved choice, the language picked on the sign-in page stays.
    setLocale({ language: prefs.language, timeZone: prefs.timezone || user.org?.timezone || '' })
  }, [prefs.language, prefs.timezone, user.org?.timezone])

  // The workspace's colour is the default accent until someone picks their own.
  useEffect(() => {
    let own = null
    try {
      own = localStorage.getItem('pm_accent')
    } catch {
      /* ignore */
    }
    if (!own && user.org?.brand_color) document.documentElement.style.setProperty('--accent', user.org.brand_color)
  }, [user.org?.brand_color])

  const [notices, setNotices] = useState([])
  const [hidden, setHidden] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('pm_notices_hidden') || '[]')
    } catch {
      return []
    }
  })
  useEffect(() => {
    api('/announcements').then(setNotices).catch(() => {})
  }, [])
  const hideNotice = (id) => {
    const next = [...hidden, id].slice(-50)
    setHidden(next)
    try {
      localStorage.setItem('pm_notices_hidden', JSON.stringify(next))
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    const load = () => {
      if (isAdmin) {
        api('/admin/reset-requests')
          .then((rows) => setPendingResets(rows.filter((r) => r.status === 'pending').length))
          .catch(() => {})
      }
      if (user.is_platform_admin) {
        api('/platform/requests?status=pending').then((rows) => setPendingLicenses(rows.length)).catch(() => {})
      }
    }
    load()
    const offNotify = onRealtime('notify', load)
    const offChanged = onChanged(load)
    return () => {
      offNotify()
      offChanged()
    }
  }, [isAdmin, user.is_platform_admin])

  useEffect(() => {
    const load = () => api('/chat/unread').then((r) => setChatUnread(r.count)).catch(() => {})
    load()
    // Live updates arrive instantly; the timer is only a safety net if the connection drops.
    const timer = setInterval(load, 45000)
    window.addEventListener('pm:chat-read', load)
    const offMessage = onRealtime('chat.message', load)
    const offDeleted = onRealtime('chat.deleted', load)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pm:chat-read', load)
      offMessage()
      offDeleted()
    }
  }, [])

  useEffect(() => setMenuOpen(false), [location.pathname])

  const issueId = params.get('issue')
  const closeIssue = () =>
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      next.delete('issue')
      return next
    })

  const navClass = ({ isActive }) => `nav-item ${isActive ? 'active' : ''}`

  return (
    <div className={`app ${collapsed ? 'collapsed' : ''}`}>
      <div className={`backdrop-mobile ${menuOpen ? 'open' : ''}`} onClick={() => setMenuOpen(false)} />
      <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
        <Link to="/" className="brand">
          {user.org?.logo_url ? <img src={user.org.logo_url} alt="" className="brand-logo" /> : (
            <span className="brand-mark">
              <Check size={18} strokeWidth={3} />
            </span>
          )}
          <span className="brand-name truncate">{user.org?.logo_url ? user.org.name : 'Trackly'}</span>
        </Link>
        {user.org && !user.org.logo_url && <div className="workspace-name truncate" title="Your workspace"><Building2 size={13} /> <span className="nav-label">{user.org.name}</span></div>}

        <NavLink to="/" end className={navClass} title={collapsed ? "Dashboard" : undefined}>
          <LayoutDashboard size={17} /> <span className="nav-label">{t('nav.dashboard')}</span>
        </NavLink>
        <NavLink to="/projects" end className={navClass} title={collapsed ? "Projects" : undefined}>
          <FolderKanban size={17} /> <span className="nav-label">{t('nav.projects')}</span>
        </NavLink>
        <NavLink to="/roadmap" className={navClass} title={collapsed ? "Roadmap" : undefined}>
          <GanttChart size={17} /> <span className="nav-label">{t('nav.roadmap')}</span>
        </NavLink>
        <NavLink to="/calendar" className={navClass} title={collapsed ? "Calendar" : undefined}>
          <CalendarDays size={17} /> <span className="nav-label">{t('nav.calendar')}</span>
        </NavLink>
        <NavLink to="/my-issues" className={navClass} title={collapsed ? "My issues" : undefined}>
          <ListChecks size={17} /> <span className="nav-label">{t('nav.myIssues')}</span>
        </NavLink>
        {mod.chat !== false && (
          <NavLink to="/chat" className={navClass} title={collapsed ? "Chat" : undefined}>
            <MessagesSquare size={17} /> <span className="nav-label">{t('nav.chat')}</span>
            {chatUnread > 0 && <span className="count" title="Unread messages">{chatUnread > 99 ? '99+' : chatUnread}</span>}
          </NavLink>
        )}
        {(mod.portfolio !== false || mod.workload !== false || mod.time !== false) && <div className="nav-section">{t('nav.groupInsight')}</div>}
        {mod.portfolio !== false && (
          <NavLink to="/portfolio" className={navClass} title={collapsed ? "Portfolio" : undefined}>
            <Briefcase size={17} /> <span className="nav-label">{t('nav.portfolio')}</span>
          </NavLink>
        )}
        {mod.workload !== false && (
          <NavLink to="/workload" className={navClass} title={collapsed ? "Workload" : undefined}>
            <Gauge size={17} /> <span className="nav-label">{t('nav.workload')}</span>
          </NavLink>
        )}
        {mod.time !== false && (
          <NavLink to="/timesheet" className={navClass} title={collapsed ? "Timesheet" : undefined}>
            <Clock size={17} /> <span className="nav-label">{t('nav.timesheet')}</span>
          </NavLink>
        )}
        {(isAdmin || user.is_platform_admin) && <div className="nav-section">{t('nav.groupManage')}</div>}
        {isAdmin && (
          <NavLink to="/users" className={navClass} title={collapsed ? "Users" : undefined}>
            <Users size={17} /> <span className="nav-label">{t('nav.users')}</span>
            {pendingResets > 0 && <span className="count" title="Pending password reset requests">{pendingResets}</span>}
          </NavLink>
        )}
        {isAdmin && (
          <NavLink to="/settings" className={navClass} title={collapsed ? 'Workspace settings' : undefined}>
            <Settings2 size={17} /> <span className="nav-label">{t('nav.settings')}</span>
          </NavLink>
        )}
        {isAdmin && (
          <NavLink to="/billing" className={navClass} title={collapsed ? 'Billing' : undefined}>
            <CreditCard size={17} /> <span className="nav-label">{t('nav.billing')}</span>
          </NavLink>
        )}
        {user.is_platform_admin && (
          <NavLink to="/platform" className={navClass} title={collapsed ? 'Owner console' : undefined}>
            <Building2 size={17} /> <span className="nav-label">{t('nav.owner')}</span>
            {pendingLicenses > 0 && <span className="count" title="License requests waiting">{pendingLicenses}</span>}
          </NavLink>
        )}

        <div className="sidebar-footer">
          <Link to="/profile" className="user-chip">
            <Avatar user={user} size={34} />
            <span className="grow">
              <div className="truncate" style={{ fontWeight: 600 }}>{user.full_name}</div>
              <div className="truncate small faint">{roleLabel(user.role)} · @{user.username}</div>
            </span>
          </Link>
          <div className="side-tools">
            <NavLink to="/support" title={t('nav.support')} aria-label={t('nav.support')}><LifeBuoy size={17} /></NavLink>
            <NavLink to="/trash" title={t('nav.trash')} aria-label={t('nav.trash')}><Trash2 size={17} /></NavLink>
            <button className="hide-mobile" onClick={toggleSidebar} title={collapsed ? 'Expand sidebar' : t('nav.collapse')} aria-label={collapsed ? 'Expand sidebar' : t('nav.collapse')} aria-pressed={collapsed}>
              {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            </button>
            <button onClick={logout} title={t('nav.signOut')} aria-label={t('nav.signOut')}><LogOut size={17} /></button>
          </div>
        </div>
      </aside>

      <div className={`main ${user.org?.read_only && !/^\/(billing|platform)/.test(location.pathname) ? 'read-only' : ''}`}>
        <header className="topbar">
          <button className="btn btn-icon btn-ghost menu-btn" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Menu size={18} />
          </button>
          <GlobalSearch />
          <button className="kbd-hint" onClick={() => setPaletteOpen(true)} title="Open the command palette">
            <Command size={13} /> {t('top.commands')} <kbd>Ctrl K</kbd>
          </button>
          <span className="grow" />
          {!readOnly && <button className="btn btn-primary top-create" onClick={startIssue} title="Create an issue (C)" aria-label="Create issue"><Plus size={16} /> <span className="hide-mobile">Create</span></button>}
          <span className="hide-mobile"><ThemeToggle /></span>
          {mod.assistant !== false && (
            <button type="button" className="btn btn-icon btn-ghost" onClick={() => window.dispatchEvent(new Event('pm:assistant-toggle'))} aria-label="Open the assistant" title="Assistant (Ctrl+J)"><Bot size={18} /></button>
          )}
          <NotificationBell />
        </header>
        <LicenseBanner path={location.pathname} />
        {notices.filter((n) => !hidden.includes(n.id)).map((n) => (
          <div key={n.id} className={`license-banner ${n.level === 'warning' ? 'warn' : ''}`}>
            <Megaphone size={16} />
            <span className="grow"><b>{n.title}</b>{n.body ? ` ${n.body}` : ''}</span>
            <button className="btn btn-ghost btn-sm btn-icon" onClick={() => hideNotice(n.id)} aria-label="Dismiss announcement"><X size={14} /></button>
          </div>
        ))}
        <Outlet />
      </div>

      <CommandPalette open={paletteOpen} setOpen={setPaletteOpen} onToggleSidebar={toggleSidebar} />
      {mod.assistant !== false && <Assistant />}
      {creatingIn && (
        <IssueForm
          projects={creatingIn}
          draft={issueDraft}
          defaultProjectId={creatingIn.find((p) => location.pathname === `/projects/${p.id}`)?.id || creatingIn[0].id}
          onClose={() => setCreatingIn(null)}
        />
      )}
      {issueId && <IssueModal key={issueId} issueId={issueId} onClose={closeIssue} />}
    </div>
  )
}
