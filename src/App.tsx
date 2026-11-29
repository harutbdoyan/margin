import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Icon } from './icons'
import { MathText } from './MathText'
import type { IconName } from './icons'
import { savedChoice, setThemeChoice } from './theme'
import type { ThemeChoice } from './theme'
import {
  STATUS_LABEL, changesOf, cleanSchedule, courseOrigin, courseProgress, fmtIvl, hhmm, isCourse, isCourseItem, isDue,
  isLearn, isMerged, loadCollection, loadMe, markKind, occurrencesOn, pagesRead, plain, saveMark, signOut, srsNext,
  takesPlace, watchChanges, weekOf,
} from './data'
import type { Change, Mark, Me, Occurrence, Schedule, StudyRecord } from './data'

const THEME_CHOICES: [ThemeChoice, string][] = [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']]
const THEME_ICON: Record<ThemeChoice, IconName> = { light: 'sun', dark: 'moon', system: 'monitor' }

type Page = 'Today' | 'Courses' | 'Schedule' | 'Notes' | 'Flashcards' | 'Study workspace'
type Workspace = { course?: string; document?: string; action?: 'add' | 'schedule' | 'program' | 'account'; tab?: 'account' | 'models' | 'usage' | 'apps' }

const NAV: { page: Page; icon: IconName }[] = [
  { page: 'Today', icon: 'today' }, { page: 'Courses', icon: 'grid' },
  { page: 'Schedule', icon: 'calendar' }, { page: 'Notes', icon: 'note' }, { page: 'Flashcards', icon: 'cards' },
]
const TABS: { page: Page; icon: IconName; label: string }[] = [
  { page: 'Today', icon: 'today', label: 'Today' }, { page: 'Courses', icon: 'grid', label: 'Courses' },
  { page: 'Schedule', icon: 'calendar', label: 'Schedule' }, { page: 'Flashcards', icon: 'cards', label: 'Cards' },
]
// one colour per course, the same everywhere (deep enough for white text: 5:1 or more)
const COURSE_COLORS = ['#3B6FB6', '#1A7A71', '#B8487A', '#94660E', '#6E55B8', '#5B6B7F', '#B4502E', '#2F7FA0']
const COLLECTIONS = ['library', 'marks', 'personal', 'schedule']
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()
const initials = (email: string) => (email.split('@')[0].split(/[._-]+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('') || '?').toUpperCase()
// "alex.smith42@…" → "Alex"; nothing name-like → ""
const firstName = (email: string) => { const p = email.split('@')[0].split(/[._\-+\d]+/).find(s => /^[a-z]{2,}$/i.test(s)); return p ? p[0].toUpperCase() + p.slice(1).toLowerCase() : '' }
const greeting = (h: number) => h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
const kindClass = (m: Mark) => m.color === 'blue' ? 'unclear' : m.color === 'pink' ? 'exam' : 'learn'
const shortName = (s: string) => s.replace(/^Introduction to /i, '').replace(/^Einführung in (die |das |den )?/i, '')
const GRADES: { grade: 1 | 2 | 3 | 4; label: string; primary?: boolean }[] = [
  { grade: 1, label: 'Again' },
  { grade: 2, label: 'Hard' },
  { grade: 3, label: 'Good', primary: true },
  { grade: 4, label: 'Easy' },
]

function buildWorkspaceSrc(target: Workspace): string {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(target)) if (v) p.set(k, v)
  const s = p.toString()
  return '/app.html' + (s ? '?' + s : '')
}

function nextUnreviewedIndex(ids: string[], from: number, done: string[]): number {
  const doneSet = new Set(done)
  const n = ids.length
  for (let step = 1; step <= n; step++) {
    const idx = (from + step) % n
    if (!doneSet.has(ids[idx])) return idx
  }
  return from
}


function MarginMark() {
  return <svg className="logo" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="16" fill="var(--acc)"/><path d="M20 14v36" stroke="#E9B949" strokeWidth="3" strokeLinecap="round"/><rect x="25" y="27" width="27" height="11" rx="3" fill="#E9B949"/><path d="M29 21h18M29 44h12" stroke="var(--on-acc)" strokeWidth="4" strokeLinecap="round"/><path d="M29 32.5h18" stroke="#1B1F24" strokeWidth="4" strokeLinecap="round"/></svg>
}

function App() {
  const [me, setMe] = useState<Me | null>(null)
  const [library, setLibrary] = useState<StudyRecord[]>([])
  const [marks, setMarks] = useState<Mark[]>([])
  const [schedule, setSchedule] = useState<Schedule>({ courses: Object.create(null), slots: [] })
  const [changes, setChanges] = useState<Change[]>([])
  const [loadError, setLoadError] = useState('')
  const [loaded, setLoaded] = useState(false)

  const [page, setPage] = useState<Page>('Today')
  const [workspaceMounted, setWorkspaceMounted] = useState(false)
  const [initialWorkspaceSrc, setInitialWorkspaceSrc] = useState('/app.html')
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [mobileNav, setMobileNav] = useState(false)
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [upcomingOpen, setUpcomingOpen] = useState(false)
  // Light, dark or the system's setting; the CSS follows the system by itself while "system" is picked
  const [themeChoice, setThemeChoiceState] = useState<ThemeChoice>(savedChoice)
  useEffect(() => {
    const sync = () => setThemeChoiceState(savedChoice()) // another tab changed it
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  // The study workspace frame says when a document is open (reader gets the whole window),
  // and passes back a fresh CSRF token after a password change.
  const [reading, setReading] = useState(false)
  const reconnectSseRef = useRef<(() => void) | null>(null)
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== location.origin || !e.data || typeof e.data !== 'object') return
      if (e.data.type === 'ls-view') {
        setReading(e.data.view === 'read')
      } else if (e.data.type === 'ls-csrf' && typeof e.data.csrf === 'string') {
        setMe(prev => prev ? { ...prev, csrf: e.data.csrf } : prev)
        reconnectSseRef.current?.()
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])
  const pickTheme = (c: ThemeChoice) => { setThemeChoice(c); setThemeChoiceState(c) }
  const [profile, setProfile] = useState<'side' | 'top' | null>(null)
  const [modal, setModal] = useState<'focus' | 'help' | 'review' | 'note' | null>(null)
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null)
  const [filter, setFilter] = useState('All courses')
  const [today, setToday] = useState(() => new Date())
  const [reviewSnapshots, setReviewSnapshots] = useState<Mark[]>([])
  const [cardIndex, setCardIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [reviewed, setReviewed] = useState<string[]>([])
  const [savingGrade, setSavingGrade] = useState(false)
  const [reviewError, setReviewError] = useState('')
  const [seconds, setSeconds] = useState(25 * 60)
  const [running, setRunning] = useState(false)
  const endTimeRef = useRef<number | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const searchDialogRef = useRef<HTMLElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const reloadSeqRef = useRef<Record<string, number>>({})

  // ---------- Loading, and staying in step with the study workspace ----------
  const reload = useCallback(async (col: string): Promise<void> => {
    if (col === '*') { await Promise.all(COLLECTIONS.map(c => reload(c))); return }
    const seq = (reloadSeqRef.current[col] || 0) + 1
    reloadSeqRef.current[col] = seq
    if (col === 'schedule') {
      const rows = await loadCollection<{ changes?: unknown }>('schedule')
      if (reloadSeqRef.current[col] === seq) setChanges(changesOf(rows.map(r => r.data)))
    } else if (col === 'library') {
      const rows = await loadCollection<StudyRecord>('library')
      if (reloadSeqRef.current[col] === seq) setLibrary(rows.map(r => ({ ...r.data, id: r.id })))
    } else if (col === 'marks') {
      const rows = await loadCollection<Mark>('marks')
      if (reloadSeqRef.current[col] === seq) setMarks(rows.map(r => ({ ...r.data, id: r.id })))
    } else if (col === 'personal') {
      const rows = await loadCollection<unknown>('personal')
      if (reloadSeqRef.current[col] === seq) setSchedule(cleanSchedule(rows.find(r => r.id === 'schedule')?.data))
    }
  }, [])
  useEffect(() => {
    let alive = true
    Promise.all([loadMe(), ...COLLECTIONS.map(c => reload(c))])
      .then(([m]) => { if (alive) { setMe(m); setLoaded(true) } })
      .catch(e => { if (alive) setLoadError(e instanceof Error ? e.message : 'Something went wrong. Reload the page.') })
    const watcher = watchChanges(col => { if (col === '*' || COLLECTIONS.includes(col)) reload(col).catch(() => {}) })
    reconnectSseRef.current = watcher.reconnect
    return () => { alive = false; reconnectSseRef.current = null; watcher.stop() }
  }, [reload])
  // Keep `today` fresh without re-rendering the entire tree while the Study workspace iframe is active
  useEffect(() => {
    if (page === 'Study workspace') return
    setToday(new Date())
    const tick = window.setInterval(() => setToday(new Date()), 60_000)
    return () => clearInterval(tick)
  }, [page])

  // ---------- What the pages show ----------
  const courses = useMemo(() => library.filter(isCourse).sort((a, b) => (b.lastOpened || b.added || 0) - (a.lastOpened || a.added || 0)), [library])
  const allCourseItems = useMemo(() => library.filter(isCourseItem), [library])
  const items = useMemo(() => allCourseItems.filter(r => !isMerged(r)), [allCourseItems])
  const itemsOf = useCallback((courseId: string) => items.filter(r => r.courseId === courseId), [items])
  const allItemIdsOf = useCallback((courseId: string) => allCourseItems.filter(r => r.courseId === courseId).map(r => r.id), [allCourseItems])
  const courseName = useCallback((id?: string) => library.find(r => r.id === id)?.title || '', [library])
  const lastRead = useMemo(() => allCourseItems.filter(r => r.lastOpened).sort((a, b) => (b.lastOpened || 0) - (a.lastOpened || 0))[0], [allCourseItems])
  const notes = useMemo(() => marks.filter(m => m.note && m.note.trim()).sort((a, b) => (b.updated || b.added || 0) - (a.updated || a.added || 0)), [marks])
  const marksById = useMemo(() => new Map(marks.map(m => [m.id, m])), [marks])
  const selectedNote = useMemo(() => selectedNoteId ? marksById.get(selectedNoteId) ?? null : null, [marksById, selectedNoteId])
  const cards = useMemo(() => reviewSnapshots.map(s => marksById.get(s.id) ?? s), [reviewSnapshots, marksById])
  const learnCards = useMemo(() => marks.filter(isLearn), [marks])
  const dueCards = useMemo(() => learnCards.filter(isDue), [learnCards])
  const week = useMemo(() => weekOf(today), [today])
  const hasTimetable = schedule.slots.length > 0
  const nowHour = today.getHours() + today.getMinutes() / 60
  const upcoming = useMemo(() => {
    const out: (Occurrence & { date: Date })[] = []
    for (let i = 0; i < 14 && out.length < 3; i++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i)
      for (const o of occurrencesOn(schedule, changes, d)) if (takesPlace(o) && (i > 0 || o.slot.e > nowHour)) out.push({ ...o, date: d })
    }
    return out.slice(0, 3)
  }, [schedule, changes, today, nowHour])

  // ---------- Keyboard, popovers, dialogs and wall-clock focus timer ----------
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setSearchOpen(v => !v) }
      if (event.key === 'Escape') { setSearchOpen(false); setMobileNav(false); setUpcomingOpen(false); setProfile(null) }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
  useEffect(() => {
    if (!profile && !upcomingOpen) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null
      if (!target) return
      if (profile && !target.closest('.account-menu, .account-button, .mobile-bar .avatar')) setProfile(null)
      if (upcomingOpen && !target.closest('.popover-wrap')) setUpcomingOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [profile, upcomingOpen])
  useEffect(() => {
    if (!searchOpen) return
    const previousFocus = document.activeElement as HTMLElement | null
    searchRef.current?.focus()
    const keepFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const controls = searchDialogRef.current?.querySelectorAll<HTMLElement>('button, input')
      if (!controls?.length) return
      const first = controls[0], last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', keepFocus)
    return () => { document.removeEventListener('keydown', keepFocus); previousFocus?.focus() }
  }, [searchOpen])
  useEffect(() => {
    const d = dialogRef.current
    if (!d) return
    if (modal && !d.open) d.showModal()
    else if (!modal && d.open) d.close()
  }, [modal])
  useEffect(() => {
    if (!running) { endTimeRef.current = null; return }
    const syncTimer = () => {
      const end = endTimeRef.current
      if (end == null) return
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000))
      setSeconds(left)
      if (left <= 0) { endTimeRef.current = null; setRunning(false) }
    }
    syncTimer()
    const timer = window.setInterval(syncTimer, 500)
    document.addEventListener('visibilitychange', syncTimer)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', syncTimer) }
  }, [running])

  function toggleFocusTimer() {
    if (running) {
      if (endTimeRef.current != null) setSeconds(Math.max(0, Math.ceil((endTimeRef.current - Date.now()) / 1000)))
      endTimeRef.current = null
      setRunning(false)
    } else {
      const base = seconds > 0 ? seconds : 1500
      if (seconds <= 0) setSeconds(1500)
      endTimeRef.current = Date.now() + base * 1000
      setRunning(true)
    }
  }
  function resetFocusTimer() {
    endTimeRef.current = null
    setRunning(false)
    setSeconds(1500)
  }

  function closePopovers() { setMobileNav(false); setSearchOpen(false); setUpcomingOpen(false); setProfile(null) }
  function navigate(next: Page) {
    if (next !== 'Study workspace') setReading(false)
    setPage(next); setQuery(''); closePopovers()
  }
  function openWorkspace(target: Workspace = {}) {
    setReading(false)
    if (!workspaceMounted) {
      setInitialWorkspaceSrc(buildWorkspaceSrc(target))
      setWorkspaceMounted(true)
    } else if (Object.keys(target).length > 0) {
      try {
        iframeRef.current?.contentWindow?.postMessage({ type: 'ls-navigate', target }, location.origin)
      } catch { /* frame not ready */ }
    }
    navigate('Study workspace')
  }
  function openReview(list: Mark[]) {
    if (!list.length) return
    setReviewSnapshots(list); setCardIndex(0); setFlipped(false); setReviewed([]); setReviewError(''); setSavingGrade(false); setModal('review')
  }
  function openNote(m: Mark) { setSelectedNoteId(m.id); setModal('note') }

  async function gradeCard(grade: 1 | 2 | 3 | 4) {
    const currentCard = cards[cardIndex]
    if (!currentCard || !me || savingGrade) return
    setSavingGrade(true)
    setReviewError('')
    const updated: Mark = { ...currentCard, srs: srsNext(currentCard.srs, grade), updated: Date.now() }
    try {
      await saveMark(updated, me.csrf)
      setMarks(prev => prev.map(m => m.id === updated.id ? updated : m))
      setReviewSnapshots(prev => prev.map(m => m.id === updated.id ? updated : m))
      const nextDone = grade === 1 ? reviewed : (reviewed.includes(updated.id) ? reviewed : [...reviewed, updated.id])
      setReviewed(nextDone)
      setFlipped(false)
      if (nextDone.length < cards.length) {
        setCardIndex(nextUnreviewedIndex(cards.map(c => c.id), cardIndex, nextDone))
      }
    } catch (e) {
      setReviewError(e instanceof Error ? e.message : 'Couldn’t save your review. Try again.')
    } finally {
      setSavingGrade(false)
    }
  }

  const q = query.trim().toLowerCase()
  const searchCourses = q ? courses.filter(c => c.title.toLowerCase().includes(q) || (c.author || '').toLowerCase().includes(q)) : courses.slice(0, 6)
  const searchItems = q ? items.filter(r => r.title.toLowerCase().includes(q)).slice(0, 8) : []
  const firstResult: Workspace | null = searchCourses[0] ? { course: searchCourses[0].id } : searchItems[0] ? { document: searchItems[0].id } : null
  const dateLabel = today.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
  const university = me?.university || 'University'

  if (loadError) return <div className="load-state"><strong>Something went wrong.</strong><p>{loadError}</p><button className="primary-button" onClick={() => location.reload()}>Reload</button></div>
  if (!loaded) return <div className="load-state" aria-busy="true"><MarginMark /><p>Loading your workspace…</p></div>

  const colorOf = (courseId?: string) => {
    const c = courses.find(x => x.id === courseId)
    if (!c) return COURSE_COLORS[5]
    const fromTimetable = Object.values(schedule.courses).find(s => s.re ? s.re.test(c.title) : s.name.toLowerCase() === c.title.toLowerCase())
    if (fromTimetable) return fromTimetable.color
    const order = [...courses].sort((a, b) => (a.added || 0) - (b.added || 0)).findIndex(x => x.id === c.id)
    return COURSE_COLORS[order % COURSE_COLORS.length]
  }
  // where a mark is from: its course (short), else the file's title
  const markSource = (m: Mark) => { const item = library.find(r => r.id === m.bookId); return shortName((item?.courseId && courseName(item.courseId)) || m.bookTitle || item?.title || '') }
  const name = firstName(me?.email || '')
  const todayLeft = occurrencesOn(schedule, changes, today).filter(o => takesPlace(o) && o.slot.e > nowHour)
  const next = upcoming[0]
  const recentMarks = [...marks].sort((a, b) => (b.updated || b.added || 0) - (a.updated || a.added || 0)).slice(0, 4)
  const weekOccs = new Map(week.map(d => [d.toDateString(), occurrencesOn(schedule, changes, d)]))
  const weekDays = week.filter(d => (d.getDay() >= 1 && d.getDay() <= 5) || weekOccs.get(d.toDateString())!.length > 0)
  const subline = [
    !hasTimetable ? '' : todayLeft.length ? `${todayLeft.length === 1 ? 'One class' : todayLeft.length + ' classes'} left today` : 'No more classes today',
    dueCards.length ? `${dueCards.length} ${dueCards.length === 1 ? 'flashcard' : 'flashcards'} waiting` : '',
  ].filter(Boolean).join(' and ')
  const STATUS_CHIP: Record<string, string> = { cancelled: 'exam', moved: 'exam', room: 'warn', changed: 'warn', extra: 'acc', exam: 'exam', movedin: 'acc' }
  const reviewDone = reviewed.length >= cards.length
  const currentCard = cards[cardIndex]

  const accountMenu = profile && <div className={`account-menu ${profile === 'top' ? 'from-top' : ''}`} role="menu" aria-label="Your account">
    <div className="account-menu-head"><span className="avatar">{initials(me?.email || '')}</span><span><strong title={me?.email}>{me?.email}</strong><small>Personal account</small></span></div>
    <div className="menu-divider" />
    <button role="menuitem" onClick={() => openWorkspace({ action: 'account' })}><Icon name="settings" size={17} />Account and AI</button>
    <button role="menuitem" onClick={() => openWorkspace({ action: 'account', tab: 'apps' })}><Icon name="plug" size={17} />AI apps<span className="menu-hint">MCP</span></button>
    <div className="menu-row" role="group" aria-label="Appearance"><Icon name="moon" size={17} /><span>Appearance</span>
      <span className="segmented">{THEME_CHOICES.map(([c, label]) => <button key={c} role="menuitemradio" aria-checked={themeChoice === c} title={label} aria-label={label} onClick={() => pickTheme(c)}><Icon name={THEME_ICON[c]} size={15} /></button>)}</span></div>
    <button role="menuitem" onClick={() => { setProfile(null); setModal('help') }}><Icon name="help" size={17} />Help</button>
    <div className="menu-divider" />
    <button role="menuitem" className="danger" onClick={() => signOut(me)}><Icon name="logout" size={17} />Sign out</button>
  </div>

  const bell = <div className="popover-wrap">
    <button className="btn icon" aria-label="Coming up" aria-expanded={upcomingOpen} onClick={() => { setProfile(null); setUpcomingOpen(v => !v) }}><Icon name="bell" size={18} />{upcoming.some(u => sameDay(u.date, today)) && <i className="badge-dot" />}</button>
    {upcomingOpen && <div className="upcoming-popover">
      <div className="popover-title">Coming up{dueCards.length > 0 && <span className="chip acc">{dueCards.length} cards due</span>}</div>
      {upcoming.map(({ slot, date, status }, i) => <p key={i}><span className="dot" style={{ background: schedule.courses[slot.c]?.color }} /><span><strong>{schedule.courses[slot.c]?.name}</strong><small>{sameDay(date, today) ? 'Today' : DAY_LONG[date.getDay()]} · {hhmm(slot.s)}–{hhmm(slot.e)}{slot.room ? ` · ${slot.room}` : ''}{status ? ` · ${STATUS_LABEL[status]}` : ''}</small></span></p>)}
      {!upcoming.length && <p><span className="dot" /><span><strong>{hasTimetable ? 'No classes in the next days' : 'No timetable yet'}</strong><small>{hasTimetable ? 'Enjoy the breathing room.' : 'Add your timetable and your next classes show up here.'}</small></span></p>}
    </div>}
  </div>

  return <div className={`app-shell${page === 'Study workspace' && reading ? ' is-reading' : ''}`}>
    {mobileNav && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}
    <aside className={`sidebar ${mobileNav ? 'mobile-open' : ''}`} aria-label="Sidebar">
      <a href="/" className="brand" onClick={event => { event.preventDefault(); navigate('Today') }}><MarginMark />Margin</a>
      <button className="search-button" onClick={() => { setMobileNav(false); setSearchOpen(true) }}><Icon name="search" size={16} /><span>Search</span><kbd>⌘K</kbd></button>
      <nav aria-label="Main navigation">{NAV.map(item => <button key={item.page} className={`nav-item ${page === item.page ? 'active' : ''}`} aria-current={page === item.page ? 'page' : undefined} onClick={() => navigate(item.page)}>
        <Icon name={item.icon} size={18} /><span>{item.page}</span>
        {item.page === 'Courses' && courses.length > 0 && <span className="nav-count">{courses.length}</span>}
        {item.page === 'Flashcards' && dueCards.length > 0 && <span className="nav-count">{dueCards.length}</span>}
      </button>)}
        <button className={`nav-item ${page === 'Study workspace' ? 'active' : ''}`} aria-current={page === 'Study workspace' ? 'page' : undefined} onClick={() => openWorkspace()}><Icon name="folder" size={18} /><span>Study workspace</span></button>
      </nav>
      <div className="nav-section"><span>Courses</span><button className="icon-mini" aria-label="Add a course" title="Add a course" onClick={() => openWorkspace({ action: 'add' })}><Icon name="plus" size={15} /></button></div>
      <div className="course-list">{courses.slice(0, 8).map(c => <button key={c.id} className="course-link" onClick={() => openWorkspace({ course: c.id })}><span className="dot" style={{ background: colorOf(c.id) }} /><span>{c.title}</span></button>)}
        {!courses.length && <button className="course-link muted" onClick={() => openWorkspace({ action: 'add' })}>Add your first course</button>}</div>
      <div className="sidebar-bottom">
        <button className={`account-button ${profile === 'side' ? 'open' : ''}`} onClick={() => { setUpcomingOpen(false); setProfile(v => v === 'side' ? null : 'side') }} aria-expanded={profile === 'side'} aria-haspopup="menu"><span className="avatar">{initials(me?.email || '')}</span><span className="account-text"><strong title={me?.email}>{me?.email}</strong><small>Personal account</small></span><Icon name="selector" size={16} /></button>
      </div>
    </aside>
    {accountMenu}

    <div className="main-shell">
      <header className="mobile-bar">
        <button className="btn icon" aria-label="Open navigation" onClick={() => setMobileNav(true)}><Icon name="menu" size={18} /></button>
        <strong>{page}</strong>
        <button className="avatar" aria-label="Your account" aria-haspopup="menu" aria-expanded={profile === 'top'} onClick={() => setProfile(v => v === 'top' ? null : 'top')}>{initials(me?.email || '')}</button>
      </header>

      {workspaceMounted && <div className={`legacy-workspace${page !== 'Study workspace' ? ' is-hidden' : ''}`} aria-hidden={page !== 'Study workspace'}>
        <iframe ref={iframeRef} src={initialWorkspaceSrc} title="Study workspace: course materials and reader" />
      </div>}

      {page !== 'Study workspace' && <main className="page-content">

        {page === 'Today' && <>
          <div className="page-head"><div><div className="eyebrow">{dateLabel}</div><h1>{greeting(today.getHours())}{name ? `, ${name}` : ''}</h1>{subline && <p className="lead">{subline}.</p>}</div>
            <div className="head-actions"><button className="btn" onClick={() => setModal('focus')}><Icon name="clock" size={17} />{running ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : 'Focus'}</button>{bell}<button className="btn primary" onClick={() => openWorkspace({ action: 'add' })}><Icon name="plus" size={17} />Add a course</button></div></div>

          <div className="today-top">
            <section className="card next-class">
              <div className="card-row"><span className="label">Next class</span>{next?.status && <span className={`chip ${STATUS_CHIP[next.status] || 'warn'}`}>{STATUS_LABEL[next.status]}</span>}</div>
              {next ? <>
                <div className="next-title"><span className="bar" style={{ background: schedule.courses[next.slot.c]?.color }} /><div><h2>{schedule.courses[next.slot.c]?.name}</h2><p>{next.slot.what}</p></div></div>
                <div className="next-meta"><span><Icon name="clock" size={16} />{sameDay(next.date, today) ? '' : DAY_LONG[next.date.getDay()] + ', '}{hhmm(next.slot.s)} – {hhmm(next.slot.e)}</span>{next.slot.room && <span><Icon name="pin" size={16} /><b>{next.slot.room}</b></span>}</div>
                {next.note && <p className="small muted">{next.note}</p>}
              </> : <div className="card-empty"><p>{hasTimetable ? 'No classes in the next two weeks.' : 'Add your timetable and your next class shows up here.'}</p>{!hasTimetable && <button className="btn sm" onClick={() => openWorkspace({ action: 'schedule' })}>Add your timetable</button>}</div>}
            </section>

            <section className="card continue">
              <span className="label">Continue reading</span>
              {lastRead ? <>
                <div className="continue-row"><span className="thumb" aria-hidden="true"><i style={{ background: colorOf(lastRead.courseId) }} /><i /><i /><i /></span>
                  <div><strong>{lastRead.title}</strong><p>{courseName(lastRead.courseId)}</p>{lastRead.pages ? <p className="small muted">Page {Math.max(1, pagesRead(lastRead))} of {lastRead.pages}</p> : null}</div></div>
                {lastRead.pages ? <div className="progress"><span style={{ width: `${Math.min(100, pagesRead(lastRead) / lastRead.pages * 100)}%`, background: colorOf(lastRead.courseId) }} /></div> : null}
                <button className="btn sm" onClick={() => openWorkspace({ document: lastRead.id })}>{lastRead.pages && pagesRead(lastRead) ? `Open at page ${pagesRead(lastRead)}` : 'Open'}<Icon name="chevron" size={15} /></button>
              </> : <div className="card-empty"><p>{courses.length ? 'Open a lecture and it shows up here.' : 'Add your first course: its slides, exercise sheets and notes.'}</p><button className="btn sm" onClick={() => courses[0] ? openWorkspace({ course: courses[0].id }) : openWorkspace({ action: 'add' })}>{courses.length ? 'Open your courses' : 'Add a course'}</button></div>}
            </section>

            <section className="card due">
              <span className="label">Flashcards due</span>
              <div className="due-number">{dueCards.length}</div>
              <p>{learnCards.length ? dueCards.length ? `About ${Math.max(1, Math.round(dueCards.length * 0.5))} min` : 'All caught up.' : 'Learn marks become flashcards.'}</p>
              {dueCards.length > 0 ? <button className="btn primary" onClick={() => openReview(dueCards)}>Start review</button> : <button className="btn" onClick={() => navigate('Flashcards')}>Your flashcards</button>}
            </section>
          </div>

          <div className="today-bottom">
            <section className="card">
              <div className="card-row"><h3>This week</h3><button className="btn ghost sm" onClick={() => navigate('Schedule')}>Open schedule<Icon name="chevron" size={15} /></button></div>
              {hasTimetable ? <div className="week-columns" style={{ ['--week-cols' as string]: weekDays.length }}>{weekDays.map(d => <div key={d.toDateString()}>
                <div className={`label ${sameDay(d, today) ? 'is-today' : ''}`}>{DAY_SHORT[d.getDay()]}{sameDay(d, today) ? ' · today' : ''}</div>
                {weekOccs.get(d.toDateString())!.map(({ slot, status }, i) => <button key={i} className={`mini-class ${takesPlace({ slot, status, note: '' }) ? '' : 'is-off'}`} style={{ ['--course' as string]: schedule.courses[slot.c]?.color }} onClick={() => navigate('Schedule')}>
                  <small>{hhmm(slot.s)}</small><strong>{shortName(schedule.courses[slot.c]?.name || '')}</strong><small>{status ? STATUS_LABEL[status] : slot.what}</small></button>)}
              </div>)}</div> : <div className="card-empty"><p>No timetable yet. Upload it once, as a PDF, a screenshot or text.</p><button className="btn sm" onClick={() => openWorkspace({ action: 'schedule' })}>Add your timetable</button></div>}
            </section>
            <section className="card">
              <div className="card-row"><h3>Recent marks</h3>{notes.length > 0 && <button className="btn ghost sm" onClick={() => navigate('Notes')}>All notes<Icon name="chevron" size={15} /></button>}</div>
              {recentMarks.map(m => <button key={m.id} className="mark-row" onClick={() => m.note ? openNote(m) : openWorkspace({ document: m.bookId })}>
                <span className="mark-meta"><span className={`chip ${kindClass(m)}`}>{markKind(m)}</span><small>{markSource(m)}{m.page ? ` · p. ${m.page}` : ''}</small></span>
                {plain(m.note || m.text || m.ai || '') ? <MathText className="mark-text" compact text={plain(m.note || m.text || m.ai || '')} /> : <span className="mark-text">A marked area of the page</span>}</button>)}
              {!recentMarks.length && <p className="muted small">Mark part of a slide in the reader as Learn, Unclear or Exam, and it shows up here.</p>}
            </section>
          </div>
        </>}

        {page === 'Courses' && <>
          <div className="page-head"><div><div className="eyebrow">{university}</div><h1>Your courses</h1><p className="lead">Slides, exercise sheets and your marks, course by course.</p></div>
            <div className="head-actions"><button className="btn primary" onClick={() => openWorkspace({ action: 'add' })}><Icon name="plus" size={17} />Add a course</button></div></div>
          <div className="tabs" role="tablist">{['All courses', university, 'My own'].map(tab => <button role="tab" aria-selected={filter === tab} className={filter === tab ? 'active' : ''} key={tab} onClick={() => setFilter(tab)}>{tab}</button>)}</div>
          <div className="course-grid">{courses.filter(c => filter === 'All courses' || (filter === 'My own' ? courseOrigin(c) === 'own' : courseOrigin(c) !== 'own')).map(course => <CourseCard key={course.id} course={course} color={colorOf(course.id)} items={itemsOf(course.id)} allItemIds={allItemIdsOf(course.id)} marks={marks} onOpen={id => openWorkspace({ course: id })} />)}
            <button className="add-card" onClick={() => openWorkspace({ action: 'add' })}><span><Icon name="plus" size={20} /></span><strong>Add a course</strong><small>Drop slides or an exercise sheet, and the AI fills in the details.</small></button>
          </div>
        </>}

        {page === 'Schedule' && <ScheduleBoard schedule={schedule} changes={changes} week={week} today={today} onOpen={() => openWorkspace({ action: 'schedule' })} />}

        {page === 'Notes' && <>
          <div className="page-head"><div><div className="eyebrow">{notes.length ? `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}` : 'Notes'}</div><h1>Your notes</h1><p className="lead">The notes you wrote on your marks.</p></div>
            <div className="head-actions"><button className="btn" onClick={() => openWorkspace()}><Icon name="folder" size={17} />Open the study workspace</button></div></div>
          <div className="notes-grid">{notes.map(m => <button className="card note-card" key={m.id} onClick={() => openNote(m)}>
            <span className="mark-meta"><span className={`chip ${kindClass(m)}`}>{markKind(m)}</span><small>{markSource(m)}{m.page ? ` · p. ${m.page}` : ''}</small></span>
            <MathText as="h3" compact text={plain(m.note)} />{m.text && <p>“{plain(m.text)}”</p>}</button>)}</div>
          {!notes.length && <div className="card empty-state"><Icon name="note" size={26} /><h3>Your notes will live here</h3><p>In the reader, draw a box around part of a slide, choose a mark and write a note on it.</p><button className="btn" onClick={() => openWorkspace()}>Open the study workspace</button></div>}
        </>}

        {page === 'Flashcards' && <>
          <div className="page-head"><div><div className="eyebrow">{learnCards.length} {learnCards.length === 1 ? 'card' : 'cards'} from your Learn marks</div><h1>Flashcards</h1><p className="lead">Every Learn mark with an explanation becomes a card.</p></div></div>
          <section className="card flash-hero">
            {learnCards.length ? <>
              <div className="due-number">{dueCards.length}</div>
              <h2>{dueCards.length ? `${dueCards.length === 1 ? 'card is' : 'cards are'} due` : 'All caught up'}</h2>
              <p>{dueCards.length ? `About ${Math.max(1, Math.round(dueCards.length * 0.5))} minutes. Cards you know well come back less often.` : 'Nothing is due right now. You can still practise them all.'}</p>
              <div className="head-actions"><button className="btn primary" onClick={() => openReview(dueCards.length ? dueCards : learnCards)}>{dueCards.length ? 'Start review' : 'Practise all cards'}</button><button className="btn" onClick={() => openWorkspace()}>Open the study workspace</button></div>
            </> : <>
              <Icon name="cards" size={30} /><h2>No cards yet</h2><p>Mark something as Learn on a slide. The AI explains it, and it becomes a flashcard here.</p>
              <div className="head-actions"><button className="btn primary" onClick={() => openWorkspace()}>Open the study workspace</button></div>
            </>}
          </section>
        </>}
      </main>}

      {page !== 'Study workspace' && <nav className="tab-bar" aria-label="Main navigation">{TABS.map(t => <button key={t.page} className={page === t.page ? 'active' : ''} aria-current={page === t.page ? 'page' : undefined} onClick={() => navigate(t.page)}><Icon name={t.icon} size={21} />{t.label}</button>)}</nav>}
    </div>

    {searchOpen && <div className="search-overlay" onClick={() => setSearchOpen(false)}><section ref={searchDialogRef} className="search-dialog" role="dialog" aria-modal="true" aria-label="Search your courses" onClick={event => event.stopPropagation()}>
      <div className="search-input-row"><Icon name="search" size={20} /><input ref={searchRef} aria-label="Search your courses and files" placeholder="Search your courses and files" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && firstResult) openWorkspace(firstResult) }} /><button className="btn icon" aria-label="Close search" onClick={() => setSearchOpen(false)}><Icon name="close" size={18} /></button></div>
      {searchCourses.length > 0 && <span className="search-label">Courses</span>}
      {searchCourses.map(course => <button className="search-result" key={course.id} onClick={() => openWorkspace({ course: course.id })}><span className="dot" style={{ background: colorOf(course.id) }} /><span><strong>{course.title}</strong><small>{course.author}</small></span><Icon name="chevron" size={16} /></button>)}
      {searchItems.length > 0 && <span className="search-label">Files</span>}
      {searchItems.map(item => <button className="search-result" key={item.id} onClick={() => openWorkspace({ document: item.id })}><Icon name="note" size={17} /><span><strong>{item.title}</strong><small>{courseName(item.courseId)}</small></span><Icon name="chevron" size={16} /></button>)}
      {!searchCourses.length && !searchItems.length && <p className="no-results">{courses.length ? 'Nothing found. Try another word.' : 'No courses yet. Add one in the study workspace.'}</p>}
      <div className="search-footer">Search inside your slides from the study workspace (⌘K there).<kbd>Esc to close</kbd></div>
    </section></div>}

    <dialog ref={dialogRef} aria-label={modal === 'focus' ? 'Focus timer' : modal === 'review' ? 'Flashcard review' : modal === 'note' ? 'Note' : 'Help'} className={`app-dialog ${modal === 'review' ? 'review-dialog' : ''}`} onClose={() => setModal(null)} onClick={event => { if (event.target === event.currentTarget) setModal(null) }}>
      <div className="dialog-body">
        <button className="dialog-close btn icon" aria-label="Close" onClick={() => setModal(null)}><Icon name="close" size={18} /></button>
        {modal === 'focus' && <div className="focus-modal"><span className="eyebrow">Focus timer</span><h2>{seconds === 0 ? 'Done. Take a short break.' : 'One thing at a time.'}</h2><p className="muted">{seconds === 0 ? 'Stretch, drink some water, then start another round.' : '25 minutes on one task. The timer keeps going while you study.'}</p><div className={`focus-timer ${running ? 'running' : ''}`}>{String(Math.floor(seconds / 60)).padStart(2, '0')}<span>:</span>{String(seconds % 60).padStart(2, '0')}</div><div className="head-actions"><button className="btn primary" onClick={toggleFocusTimer}><Icon name={running ? 'pause' : 'play'} size={17} />{running ? 'Pause' : seconds === 1500 ? 'Start' : seconds === 0 ? 'Start again' : 'Resume'}</button><button className="btn" onClick={resetFocusTimer}>Reset</button></div></div>}
        {modal === 'help' && <div className="help-modal"><span className="eyebrow">Help</span><h2>Getting started</h2><div className="help-steps">
          <div><Icon name="book" /><span><strong>Add your courses</strong><p>In the study workspace, add a course with its slides and exercise sheets. The AI fills in the details.</p></span></div>
          <div><Icon name="target" /><span><strong>Mark what matters</strong><p>Draw a box on a slide and choose Unclear, Learn or Exam. The AI explains Unclear marks; Learn marks become flashcards.</p></span></div>
          <div><Icon name="calendar" /><span><strong>Add your timetable</strong><p>Upload it once (a PDF, screenshot or text) and your week shows up on Today and Schedule.</p></span></div>
          <div><Icon name="settings" /><span><strong>Connect an AI</strong><p>Open your account (bottom left), choose Account and AI, pick a provider and paste your key.</p></span></div>
        </div><button className="btn primary" onClick={() => setModal(null)}>Got it</button></div>}
        {modal === 'note' && (selectedNote ? <article className="note-modal"><span className="mark-meta"><span className={`chip ${kindClass(selectedNote)}`}>{markKind(selectedNote)}</span><small>{markSource(selectedNote)} · page {selectedNote.page ?? '?'}</small></span><MathText as="p" className="note-text" text={plain(selectedNote.note)} />{selectedNote.text && <blockquote>{plain(selectedNote.text)}</blockquote>}<div className="note-modal-footer"><button className="btn" onClick={() => { setModal(null); openWorkspace({ document: selectedNote.bookId }) }}>Open the slide<Icon name="chevron" size={15} /></button></div></article> : <div className="help-modal"><span className="eyebrow">Note</span><h2>This note was removed</h2><p className="muted">It was deleted in another tab or by an AI app undo.</p><button className="btn primary" onClick={() => setModal(null)}>Close</button></div>)}
        {modal === 'review' && cards.length > 0 && <div className="review-modal">
          <div className="review-meta">
            <span className="label">{reviewDone ? `Session complete · ${cards.length} ${cards.length === 1 ? 'card' : 'cards'}` : `Card ${reviewed.length + 1} of ${cards.length} · ${markSource(currentCard)}`}</span>
            <button className="btn ghost sm" onClick={() => setModal(null)}>End review</button>
          </div>
          <div className="progress"><span style={{ width: `${reviewed.length / cards.length * 100}%` }} /></div>
          {reviewDone ? <div className="review-complete"><Icon name="check" size={28} /><h2>All {cards.length} {cards.length === 1 ? 'card' : 'cards'} done</h2><p className="muted">Your spaced-repetition intervals are saved.</p><div className="head-actions"><button className="btn primary" onClick={() => setModal(null)}>Done</button><button className="btn" onClick={() => openReview(cards)}>Practise again</button></div></div> : <>
            <div className="flashcard"><span className={`chip ${kindClass(currentCard)}`}>Learn{currentCard.page ? ` · p. ${currentCard.page}` : ''}</span>
              <MathText as="h2" text={plain(currentCard.text) || `What did you mark on page ${currentCard.page}?`} />
              {flipped && <><div className="rule" /><MathText as="p" text={plain(currentCard.ai).replace(/^(Definition|Theorem|Formula|Method|Satz|Formel|Methode)\.?\s*/i, '')} /></>}</div>
            <div className="review-controls">{flipped ? GRADES.map(({ grade, label, primary }) => (
              <button key={grade} className={`btn grade-btn ${primary ? 'primary' : ''}`} disabled={savingGrade} onClick={() => gradeCard(grade)}>
                <span>{label}</span>
                <small>{fmtIvl(srsNext(currentCard.srs, grade).ivl)}</small>
              </button>
            )) : <button className="btn primary" onClick={() => setFlipped(true)}>Show the answer</button>}</div>
            {reviewError && <p className="review-error" role="alert">{reviewError}</p>}
          </>}
        </div>}
      </div>
    </dialog>
    {running && modal !== 'focus' && <button className="floating-timer" onClick={() => setModal('focus')}><Icon name="clock" size={16} />Focus<span>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span></button>}
  </div>
}

function CourseCard({ course, color, items, allItemIds, marks, onOpen }: { course: StudyRecord; color: string; items: StudyRecord[]; allItemIds: string[]; marks: Mark[]; onOpen: (id: string) => void }) {
  const progress = courseProgress(items)
  const lectures = items.filter(i => i.kind === 'slides' || i.kind === 'lecture').length
  const sheets = items.filter(i => i.kind === 'exercise' || i.kind === 'exslides').length
  const docs = items.filter(i => i.kind === 'doc').length
  const ids = new Set(allItemIds)
  const markCount = marks.filter(m => m.bookId && ids.has(m.bookId)).length
  return <button className="card course-card" onClick={() => onOpen(course.id)}>
    <div className="course-band" style={{ background: color, '--band': color } as CSSProperties}><small>{course.author || (courseOrigin(course) === 'own' ? 'Your own course' : '\u00a0')}</small><i /><i /></div>
    <div className="course-body">
      <h3 title={course.title}>{course.title}</h3>
      <p className="course-counts">
        <span>{lectures} {lectures === 1 ? 'lecture' : 'lectures'}</span>
        <span>{sheets} {sheets === 1 ? 'sheet' : 'sheets'}</span>
        {docs > 0 && <span>{docs} {docs === 1 ? 'doc' : 'docs'}</span>}
        <span>{markCount} {markCount === 1 ? 'mark' : 'marks'}</span>
      </p>
      <div className="card-row small"><span className="muted">{progress ? 'Read' : 'Not started yet'}</span>{progress > 0 && <strong>{progress}%</strong>}</div>
      <div className="progress"><span style={{ width: `${progress}%`, background: color }} /></div>
    </div>
  </button>
}

const HOUR_PX = 60

// Assign side-by-side columns to overlapping sessions within a single day
type PlacedOccurrence = Occurrence & { col: number; cols: number }
function layoutDay(occs: Occurrence[]): PlacedOccurrence[] {
  const sorted = [...occs].sort((a, b) => a.slot.s - b.slot.s || a.slot.e - b.slot.e)
  const placed: PlacedOccurrence[] = []
  let cluster: PlacedOccurrence[] = []
  let clusterEnd = -Infinity
  let colEnds: number[] = []

  const flush = () => {
    const cols = Math.max(1, colEnds.length)
    for (const item of cluster) item.cols = cols
    cluster = []
    colEnds = []
    clusterEnd = -Infinity
  }

  for (const occ of sorted) {
    if (cluster.length && occ.slot.s >= clusterEnd) flush()
    let col = colEnds.findIndex(end => end <= occ.slot.s)
    if (col < 0) { col = colEnds.length; colEnds.push(occ.slot.e) }
    else colEnds[col] = occ.slot.e
    clusterEnd = Math.max(clusterEnd, occ.slot.e)
    const entry: PlacedOccurrence = { ...occ, col, cols: 1 }
    cluster.push(entry)
    placed.push(entry)
  }
  if (cluster.length) flush()
  return placed
}

function ScheduleBoard({ schedule, changes, week, today, onOpen }: { schedule: Schedule; changes: Change[]; week: Date[]; today: Date; onOpen: () => void }) {
  if (!schedule.slots.length) return <>
    <div className="page-head"><div><div className="eyebrow">Your week</div><h1>Schedule</h1></div></div>
    <div className="card empty-state"><Icon name="calendar" size={26} /><h3>Import your timetable</h3><p>Upload it once, as a PDF, a screenshot or text. The AI reads it and builds your week, including cancelled classes and room changes.</p><button className="btn primary" onClick={onOpen}>Add your timetable</button></div>
  </>
  const byDay = new Map(week.map(d => [d.toDateString(), occurrencesOn(schedule, changes, d)]))
  const days = week.filter(d => d.getDay() >= 1 && d.getDay() <= 5 || byDay.get(d.toDateString())!.length > 0)
  const all = [...byDay.values()].flat().map(o => o.slot).concat(schedule.slots)
  const start = Math.max(0, Math.floor(Math.min(...all.map(s => s.s), 9)))
  const end = Math.min(24, Math.ceil(Math.max(...all.map(s => s.e), start + 6)))
  const hours = Array.from({ length: end - start }, (_, i) => start + i)
  const range = `${week[0].toLocaleDateString(undefined, { month: 'long', day: 'numeric' })} – ${week[6].toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}`
  const changed = days.flatMap(d => byDay.get(d.toDateString())!.filter(o => !!o.status).map(o => ({ ...o, d })))
  const CHIP: Record<string, string> = { cancelled: 'exam', moved: 'exam', room: 'warn', changed: 'warn', extra: 'acc', exam: 'exam', movedin: 'acc' }
  return <>
    <div className="page-head"><div><div className="eyebrow">{range}</div><h1>Schedule</h1></div><div className="head-actions"><button className="btn" onClick={onOpen}>Replace from files</button></div></div>
    <div className="schedule-layout">
      <div className="card schedule-card"><div className="schedule-board" style={{ gridTemplateColumns: `48px repeat(${days.length}, minmax(0, 1fr))` }}>
        <div className="schedule-times"><div className="schedule-day-head" />{hours.map(h => <span key={h} style={{ height: HOUR_PX }}>{hhmm(h)}</span>)}</div>
        {days.map(d => <div className={`schedule-day ${sameDay(today, d) ? 'is-today' : ''}`} key={d.toDateString()}>
          <div className="schedule-day-head">{DAY_SHORT[d.getDay()]} {d.getDate()}</div>
          <div className="schedule-hours" style={{ height: hours.length * HOUR_PX }}>{hours.map(h => <span key={h} style={{ height: HOUR_PX }} />)}
            {layoutDay(byDay.get(d.toDateString())!).map(({ slot, status, col, cols }, i) => <button key={i} className={`schedule-block ${takesPlace({ slot, status, note: '' }) ? '' : 'is-off'}`} onClick={onOpen} style={{
              top: (slot.s - start) * HOUR_PX + 2,
              height: Math.max(40, (slot.e - slot.s) * HOUR_PX - 4),
              left: `calc(${(col / cols) * 100}% + 3px)`,
              width: `calc(${(1 / cols) * 100}% - 6px)`,
              ['--course' as string]: schedule.courses[slot.c]?.color,
            }}>
              <strong>{shortName(schedule.courses[slot.c]?.name || '')}</strong><small>{hhmm(slot.s)}{slot.room ? ` · ${slot.room}` : ''}</small>
              {status ? <small className={`status ${CHIP[status] || ''}`}>{STATUS_LABEL[status]}</small> : <small className="muted">{slot.what}</small>}
            </button>)}
          </div>
        </div>)}
      </div></div>
      <aside className="schedule-side">
        <section className="card"><h3>Changes this week</h3>
          {changed.map((o, i) => <div className="change-row" key={i}><span className={`chip ${CHIP[o.status] || 'warn'}`}>{STATUS_LABEL[o.status]}</span><strong>{schedule.courses[o.slot.c]?.name}, {DAY_SHORT[o.d.getDay()]} {hhmm(o.slot.s)}</strong>{(o.note || o.slot.room) && <small>{o.note || o.slot.room}</small>}</div>)}
          {!changed.length && <p className="muted small">No changes announced this week.</p>}
        </section>
      </aside>
    </div>
  </>
}

export default App
