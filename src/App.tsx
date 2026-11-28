import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CourseArt, Icon } from './icons'
import type { IconName } from './icons'
import { savedChoice, setThemeChoice } from './theme'
import type { ThemeChoice } from './theme'
import {
  STATUS_LABEL, changesOf, cleanSchedule, courseOrigin, courseProgress, hhmm, isCourse, isCourseItem, isDue, isLearn, isLearnMark,
  isMerged, loadCollection, loadMe, markKind, markTone, occurrencesOn, plain, signOut, takesPlace, watchChanges, weekOf,
} from './data'
import type { Change, Mark, Me, Occurrence, Schedule, StudyRecord } from './data'

const THEME_CHOICES: [ThemeChoice, string][] = [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']]
const THEME_ICON: Record<ThemeChoice, IconName> = { light: 'sun', dark: 'moon', system: 'monitor' }

type Page = 'Overview' | 'My courses' | 'Schedule' | 'My notes' | 'Flashcards' | 'Study workspace'
type Workspace = { course?: string; document?: string; action?: 'add' | 'schedule' | 'program' | 'account' }

const NAV: { page: Page; icon: IconName }[] = [
  { page: 'Overview', icon: 'grid' }, { page: 'My courses', icon: 'book' },
  { page: 'Schedule', icon: 'calendar' }, { page: 'My notes', icon: 'note' }, { page: 'Flashcards', icon: 'cards' },
]
const TONES = ['blue', 'peach', 'sage', 'lavender']
const COLLECTIONS = ['library', 'marks', 'personal', 'schedule']
const DAY_SHORT = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const HEADINGS: Record<Exclude<Page, 'Study workspace'>, [string, string, string]> = {
  'Overview': ['A LITTLE PROGRESS, EVERY DAY', 'Your space to grow.', 'Pick up where you left off.'],
  'My courses': ['MAKE SPACE FOR WHAT MATTERS', 'Follow your curiosity.', 'Everything you’re learning, in one place.'],
  'Schedule': ['YOUR WEEK', 'A little structure. More possibility.', 'Your classes this week, from your timetable.'],
  'My notes': ['IDEAS WORTH KEEPING', 'Your notes.', 'The notes you wrote on your marks.'],
  'Flashcards': ['SMALL CARDS. LASTING KNOWLEDGE.', 'Your flashcards.', 'Every Learn mark becomes a card.'],
}
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()
const initials = (email: string) => (email.split('@')[0].split(/[._-]+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('') || '?').toUpperCase()

function App() {
  const [me, setMe] = useState<Me | null>(null)
  const [library, setLibrary] = useState<StudyRecord[]>([])
  const [marks, setMarks] = useState<Mark[]>([])
  const [schedule, setSchedule] = useState<Schedule>({ courses: {}, slots: [] })
  const [changes, setChanges] = useState<Change[]>([])
  const [loadError, setLoadError] = useState('')
  const [loaded, setLoaded] = useState(false)

  const [page, setPage] = useState<Page>('Overview')
  const [workspace, setWorkspace] = useState<Workspace>({})
  const [workspaceKey, setWorkspaceKey] = useState(0)
  const [mobileNav, setMobileNav] = useState(false)
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [upcomingOpen, setUpcomingOpen] = useState(false)
  // Light, dark or the system's setting; the CSS follows the system by itself while "system" is picked
  const [themeChoice, setThemeChoiceState] = useState<ThemeChoice>(savedChoice)
  const [themeOpen, setThemeOpen] = useState(false)
  useEffect(() => {
    const sync = () => setThemeChoiceState(savedChoice()) // another tab changed it
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  // The study workspace frame says when a document is open: then the reader gets the whole window
  const [reading, setReading] = useState(false)
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== location.origin || !e.data || e.data.type !== 'ls-view') return
      setReading(e.data.view === 'read')
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])
  const pickTheme = (c: ThemeChoice) => { setThemeChoice(c); setThemeChoiceState(c); setThemeOpen(false) }
  const [profile, setProfile] = useState<'side' | 'top' | null>(null)
  const [modal, setModal] = useState<'focus' | 'help' | 'review' | 'note' | null>(null)
  const [selectedNote, setSelectedNote] = useState<Mark | null>(null)
  const [filter, setFilter] = useState('All courses')
  const [today, setToday] = useState(() => new Date())
  const [selectedDay, setSelectedDay] = useState(() => new Date())
  const [cards, setCards] = useState<Mark[]>([])
  const [cardIndex, setCardIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [reviewed, setReviewed] = useState<string[]>([])
  const [seconds, setSeconds] = useState(25 * 60)
  const [running, setRunning] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const searchDialogRef = useRef<HTMLElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)

  // ---------- Loading, and staying in step with the study workspace ----------
  const reload = useCallback(async (col: string): Promise<void> => {
    if (col === '*') { await Promise.all(COLLECTIONS.map(c => reload(c))); return }
    if (col === 'schedule') setChanges(changesOf((await loadCollection<{ changes?: unknown }>('schedule')).map(r => r.data)))
    else if (col === 'library') setLibrary((await loadCollection<StudyRecord>('library')).map(r => ({ ...r.data, id: r.id })))
    else if (col === 'marks') setMarks((await loadCollection<Mark>('marks')).map(r => ({ ...r.data, id: r.id })))
    else if (col === 'personal') {
      const rows = await loadCollection<unknown>('personal')
      setSchedule(cleanSchedule(rows.find(r => r.id === 'schedule')?.data))
    }
  }, [])
  useEffect(() => {
    let alive = true
    Promise.all([loadMe(), ...COLLECTIONS.map(c => reload(c))])
      .then(([m]) => { if (alive) { setMe(m); setLoaded(true) } })
      .catch(e => { if (alive) setLoadError(e instanceof Error ? e.message : 'Something went wrong. Reload the page.') })
    const stop = watchChanges(col => { if (col === '*' || COLLECTIONS.includes(col)) reload(col).catch(() => {}) })
    const tick = window.setInterval(() => setToday(new Date()), 60_000)
    return () => { alive = false; stop(); clearInterval(tick) }
  }, [reload])

  // ---------- What the pages show ----------
  const courses = useMemo(() => library.filter(isCourse).sort((a, b) => (b.lastOpened || b.added || 0) - (a.lastOpened || a.added || 0)), [library])
  const items = useMemo(() => library.filter(r => isCourseItem(r) && !isMerged(r)), [library])
  const itemsOf = useCallback((courseId: string) => items.filter(r => r.courseId === courseId), [items])
  const courseName = useCallback((id?: string) => library.find(r => r.id === id)?.title || '', [library])
  const lastRead = useMemo(() => library.filter(r => isCourseItem(r) && r.lastOpened).sort((a, b) => (b.lastOpened || 0) - (a.lastOpened || 0))[0], [library])
  const notes = useMemo(() => marks.filter(m => m.note && m.note.trim()).sort((a, b) => (b.updated || b.added || 0) - (a.updated || a.added || 0)), [marks])
  const learnCards = useMemo(() => marks.filter(isLearn), [marks])
  const dueCards = useMemo(() => learnCards.filter(isDue), [learnCards])
  const markCounts = useMemo(() => ({ Unclear: marks.filter(m => m.color === 'blue').length, Learn: marks.filter(isLearnMark).length, Exam: marks.filter(m => m.color === 'pink').length }), [marks])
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

  // ---------- Keyboard, dialogs and the focus timer ----------
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setSearchOpen(v => !v) }
      if (event.key === 'Escape') { setSearchOpen(false); setMobileNav(false); setUpcomingOpen(false); setProfile(null); setThemeOpen(false) }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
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
    if (!running) return
    const timer = window.setInterval(() => setSeconds(value => {
      if (value <= 1) { setRunning(false); return 0 }
      return value - 1
    }), 1000)
    return () => window.clearInterval(timer)
  }, [running])

  function closePopovers() { setMobileNav(false); setSearchOpen(false); setUpcomingOpen(false); setProfile(null); setThemeOpen(false) }
  function navigate(next: Page) { setPage(next); setQuery(''); closePopovers() }
  function openWorkspace(target: Workspace = {}) {
    setWorkspace(target)
    setWorkspaceKey(value => value + 1)
    navigate('Study workspace')
  }
  function openReview(list: Mark[]) {
    if (!list.length) return
    setCards(list); setCardIndex(0); setFlipped(false); setReviewed([]); setModal('review')
  }
  function openNote(m: Mark) { setSelectedNote(m); setModal('note') }

  const workspaceSrc = '/app.html' + (() => {
    const p = new URLSearchParams()
    for (const [k, v] of Object.entries(workspace)) if (v) p.set(k, v)
    const s = p.toString()
    return s ? '?' + s : ''
  })()

  const q = query.trim().toLowerCase()
  const searchCourses = q ? courses.filter(c => c.title.toLowerCase().includes(q) || (c.author || '').toLowerCase().includes(q)) : courses.slice(0, 6)
  const searchItems = q ? items.filter(r => r.title.toLowerCase().includes(q)).slice(0, 8) : []
  const firstResult: Workspace | null = searchCourses[0] ? { course: searchCourses[0].id } : searchItems[0] ? { document: searchItems[0].id } : null
  const dateLabel = today.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
  const university = me?.university || 'University'

  if (loadError) return <div className="load-state"><strong>Something went wrong.</strong><p>{loadError}</p><button className="primary-button" onClick={() => location.reload()}>Reload</button></div>
  if (!loaded) return <div className="load-state" aria-busy="true"><span className="brand-symbol"><i /><i /><i /><i /></span><p>Loading your workspace…</p></div>

  const selectedSlots = occurrencesOn(schedule, changes, selectedDay)
  const cardProps = { itemsOf, university, onOpen: (id: string) => openWorkspace({ course: id }) }
  const heading = page === 'Study workspace' ? null : HEADINGS[page]

  return <div className={`app-shell${page === 'Study workspace' && reading ? ' is-reading' : ''}`}>
    {mobileNav && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}
    <aside className={`sidebar ${mobileNav ? 'mobile-open' : ''}`}>
      <a href="/" className="wordmark" onClick={event => { event.preventDefault(); navigate('Overview') }}><span className="brand-symbol"><i /><i /><i /><i /></span>studies<span className="wordmark-dot">.</span></a>
      <button className="workspace-switch" onClick={() => navigate('My courses')}><span className="workspace-avatar">{university[0]}</span><span><strong>{university}</strong><small>{courses.length} {courses.length === 1 ? 'course' : 'courses'}</small></span><Icon name="chevron" size={15} /></button>
      <div className="nav-label">WORKSPACE</div>
      <nav aria-label="Main navigation">{NAV.map(item => <button key={item.page} className={`nav-item ${page === item.page ? 'active' : ''}`} aria-current={page === item.page ? 'page' : undefined} onClick={() => navigate(item.page)}>
        <Icon name={item.icon} /><span>{item.page}</span>
        {item.page === 'My courses' && courses.length > 0 && <span className="nav-count">{courses.length}</span>}
        {item.page === 'Flashcards' && dueCards.length > 0 && <span className="nav-count">{dueCards.length}</span>}
      </button>)}</nav>
      <div className="nav-divider" />
      <div className="nav-label">YOUR LIBRARY</div>
      <button className={`nav-item ${page === 'Study workspace' ? 'active' : ''}`} onClick={() => openWorkspace()}><Icon name="folder" /><span>Study workspace</span></button>
      <button className="nav-item add-course-nav" onClick={() => openWorkspace({ action: 'add' })}><Icon name="plus" /><span>Add a course</span></button>
      <div className="sidebar-bottom">
        <div className="focus-prompt"><span className="focus-symbol"><Icon name="leaf" size={23} /></span><strong>Find your flow.</strong><p>A little focus goes a long way.</p><button onClick={() => setModal('focus')}>{running ? 'Back to your session' : 'Start a focus session'}<Icon name="arrow" size={15} /></button></div>
        <button className="nav-item help-button" onClick={() => setModal('help')}><Icon name="help" /><span>A little help?</span></button>
        <button className="profile-button" onClick={() => setProfile(v => v === 'side' ? null : 'side')} aria-expanded={profile === 'side'} aria-haspopup="menu"><span className="user-avatar">{initials(me?.email || '')}</span><span><strong title={me?.email}>{me?.email}</strong><small>Account and AI</small></span><Icon name="chevron" size={15} /></button>
      </div>
    </aside>
    {profile && <div className={`profile-popover ${profile === 'top' ? 'from-top' : ''}`} role="menu">
        <strong>{me?.email}</strong>
        <p>{university}</p>
        <button role="menuitem" onClick={() => openWorkspace({ action: 'account' })}><Icon name="settings" size={17} /> Account, AI and usage</button>
        <button role="menuitem" onClick={() => signOut(me)}><Icon name="logout" size={17} /> Sign out</button>
      </div>}

    <div className="main-shell">
      <header className="topbar">
        <div className="breadcrumb"><button className="mobile-menu icon-button" aria-label="Open navigation" onClick={() => setMobileNav(true)}><Icon name="menu" /></button><span>Workspace</span><Icon name="chevron" size={13} /><strong>{page}</strong></div>
        <div className="topbar-actions">
          <button className="global-search" onClick={() => setSearchOpen(true)}><Icon name="search" size={17} /><span>Search your courses…</span><kbd>⌘ K</kbd></button>
          <span className="topbar-divider" />
          <div className="notification-wrap">
            <button className="icon-button theme-button" aria-label="Appearance" title="Appearance" aria-haspopup="menu" aria-expanded={themeOpen} onClick={() => { setProfile(null); setUpcomingOpen(false); setThemeOpen(v => !v) }}><Icon name={THEME_ICON[themeChoice]} /></button>
            {themeOpen && <div className="theme-popover" role="menu" aria-label="Appearance">
              {THEME_CHOICES.map(([c, label]) => <button key={c} role="menuitemradio" aria-checked={themeChoice === c} className={themeChoice === c ? 'is-current' : ''} onClick={() => pickTheme(c)}><Icon name={THEME_ICON[c]} size={17} />{label}{themeChoice === c && <Icon name="check" size={16} className="theme-check" />}</button>)}
            </div>}
          </div>
          <div className="notification-wrap">
            <button className="icon-button notification-button" aria-label="Coming up" aria-expanded={upcomingOpen} onClick={() => { setProfile(null); setThemeOpen(false); setUpcomingOpen(v => !v) }}><Icon name="bell" />{upcoming.some(u => sameDay(u.date, today)) && <i />}</button>
            {upcomingOpen && <div className="notification-popover">
              <div className="popover-heading">Coming up {dueCards.length > 0 && <span>{dueCards.length} cards due</span>}</div>
              {upcoming.map(({ slot, date, status }, i) => <p key={i}><span className="reminder-dot" style={{ background: schedule.courses[slot.c]?.color }} /><span><strong>{schedule.courses[slot.c]?.name}</strong><small>{sameDay(date, today) ? 'Today' : DAY_LONG[date.getDay()]} · {hhmm(slot.s)}–{hhmm(slot.e)} · {slot.what}{slot.room ? ` · ${slot.room}` : ''}{status && status !== 'changed' ? ` · ${STATUS_LABEL[status]}` : ''}</small></span></p>)}
              {!upcoming.length && <p><span className="reminder-dot peach" /><span><strong>{hasTimetable ? 'No classes in the next days' : 'No timetable yet'}</strong><small>{hasTimetable ? 'Enjoy the breathing room.' : 'Add your timetable and your next classes show up here.'}</small></span></p>}
              {dueCards.length > 0 ? <button onClick={() => { setUpcomingOpen(false); openReview(dueCards) }}>Review your flashcards <Icon name="arrow" size={16} /></button>
                : <button onClick={() => navigate('Schedule')}>Open your schedule <Icon name="arrow" size={16} /></button>}
            </div>}
          </div>
          <button className="top-avatar" aria-label="Your account" aria-haspopup="menu" aria-expanded={profile === 'top'} onClick={() => setProfile(v => v === 'top' ? null : 'top')}>{initials(me?.email || '')}</button>
        </div>
      </header>

      {page === 'Study workspace' ? <div className="legacy-workspace">
        <div className="workspace-notice"><span><span className="status-dot" />Study workspace</span><small>Your slides, marks, notes and AI tools</small><button onClick={() => navigate('Overview')}>Back to overview<Icon name="arrow" size={15} /></button></div>
        <iframe key={workspaceKey} src={workspaceSrc} title="Study workspace: course materials and reader" />
      </div> :
      <main className="page-content">
        {heading && <div className="page-heading"><div><div className="eyebrow">{heading[0]}</div><h1>{heading[1]}</h1><p>{heading[2]}</p></div><div className="heading-meta"><span className="date-label"><Icon name="calendar" size={15} />{dateLabel}</span></div></div>}

        {page === 'Overview' && <>
          <div className="overview-layout">
            <div className="overview-main">
              <section className="welcome-banner"><div className="welcome-copy">
                <span className="pill-tag"><span />{lastRead ? 'WHERE YOU LEFT OFF' : 'YOUR NEXT CHAPTER'}</span>
                {lastRead ? <h2>{lastRead.title.length > 46 ? lastRead.title.slice(0, 44) + '…' : lastRead.title}</h2> : <h2>Big ideas start with<br />a little <em>curiosity.</em></h2>}
                <p>{lastRead ? courseName(lastRead.courseId) || 'Pick up right where you stopped.' : courses.length ? 'Open a course to start reading.' : 'Add your first course: its slides, exercise sheets and notes.'}</p>
                <button className="primary-button" onClick={() => lastRead ? openWorkspace({ document: lastRead.id }) : courses[0] ? openWorkspace({ course: courses[0].id }) : openWorkspace({ action: 'add' })}>{lastRead ? 'Keep reading' : courses.length ? 'Open your courses' : 'Add a course'}<Icon name="arrow" size={17} /></button>
              </div><div className="growth-art" aria-hidden="true"><span className="art-sun" /><span className="orbit orbit-one" /><span className="orbit orbit-two" /><span className="growth-stem" /><span className="growth-leaf leaf-one" /><span className="growth-leaf leaf-two" /><span className="growth-leaf leaf-three" /><span className="art-spark one"><Icon name="spark" size={24} /></span><span className="art-spark two"><Icon name="spark" size={16} /></span></div></section>
              <div className="stats-row">
                <div className="stat"><span className="stat-icon sage"><Icon name="book" size={21} /></span><div><strong>{courses.length}<small>{courses.length === 1 ? 'course' : 'courses'}</small></strong><p>{items.length} {items.length === 1 ? 'file' : 'files'} in total</p></div></div>
                <div className="stat"><span className="stat-icon peach"><Icon name="target" size={21} /></span><div><strong>{marks.length}<small>marks</small></strong><p>{markCounts.Unclear} unclear · {markCounts.Exam} for the exam</p></div></div>
                <div className="stat"><span className="stat-icon lavender"><Icon name="note" size={21} /></span><div><strong>{notes.length}<small>{notes.length === 1 ? 'note' : 'notes'}</small></strong><p>On your marks</p></div></div>
              </div>
              <section className="course-section"><div className="section-heading"><h2>Your courses</h2>{courses.length > 0 && <button className="text-link" onClick={() => navigate('My courses')}>All courses<Icon name="arrow" size={16} /></button>}</div>
                <div className="course-grid">{courses.slice(0, 3).map((course, index) => <CourseCard key={course.id} course={course} index={index} {...cardProps} />)}{!courses.length && <button className="empty-add" onClick={() => openWorkspace({ action: 'add' })}><Icon name="plus" /> Add your first course</button>}</div>
              </section>
              <section className="notes-section"><div className="section-heading"><h2>Recent notes</h2>{notes.length > 0 && <button className="text-link" onClick={() => navigate('My notes')}>All notes<Icon name="arrow" size={16} /></button>}</div>
                <div className="recent-notes">{notes.slice(0, 3).map(m => <NoteRow key={m.id} m={m} courseName={courseName} onOpen={openNote} />)}{!notes.length && <p className="muted">Mark a part of a slide in the study workspace and add a note to it: it shows up here.</p>}</div>
              </section>
            </div>
            <aside className="overview-rail">
              <section className="today-card"><div className="section-heading"><h2>Your week</h2><span className="today-dot" /></div>
                <div className="week-strip">{week.map(d => <button key={d.toDateString()} className={sameDay(selectedDay, d) ? 'selected' : ''} onClick={() => setSelectedDay(d)} aria-label={`Show ${DAY_LONG[d.getDay()]}`} aria-pressed={sameDay(selectedDay, d)}><span>{DAY_SHORT[d.getDay()]}</span><strong>{d.getDate()}</strong>{sameDay(d, today) && <i />}</button>)}</div>
                <div className="day-caption">{sameDay(selectedDay, today) ? 'TODAY' : DAY_LONG[selectedDay.getDay()].toUpperCase()}<span>{(n => n ? `${n} ${n === 1 ? 'class' : 'classes'}` : 'No classes')(selectedSlots.filter(takesPlace).length)}</span></div>
                <div className="agenda">{!hasTimetable ? <div className="weekend-message"><Icon name="calendar" size={29} /><p>No timetable yet.<br />Add it once and your week appears here.</p><button className="text-link" onClick={() => openWorkspace({ action: 'schedule' })}>Add your timetable<Icon name="arrow" size={14} /></button></div>
                  : !selectedSlots.length ? <div className="weekend-message"><Icon name="leaf" size={29} /><p>Nothing scheduled.<br />Make a little time for yourself.</p></div>
                  : selectedSlots.map(({ slot, status }, i) => <button className={`agenda-event ${takesPlace({ slot, status, note: '' }) ? '' : 'is-off'}`} key={i} style={{ ['--tone' as string]: schedule.courses[slot.c]?.color }} onClick={() => openWorkspace({ action: 'schedule' })}><span className="event-time">{hhmm(slot.s)}<span className="event-line" /></span><span className="event-content"><small>{slot.what} · {hhmm(slot.s)} – {hhmm(slot.e)}{status && status !== 'changed' ? ` · ${STATUS_LABEL[status]}` : ''}</small><strong>{schedule.courses[slot.c]?.name}</strong><span>{slot.room}</span></span></button>)}</div>
                <button className="rail-link" onClick={() => navigate('Schedule')}>View full schedule<Icon name="arrow" size={16} /></button>
              </section>
              <section className="weekly-goal"><div className="goal-top"><span><Icon name="cards" size={19} />Your flashcards</span><Icon name="spark" size={18} /></div>
                <div className="goal-body"><div className="goal-ring"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="33" /><circle cx="40" cy="40" r="33" strokeDasharray="207.3" strokeDashoffset={learnCards.length ? 207.3 * dueCards.length / learnCards.length : 207.3} /></svg><span>{learnCards.length - dueCards.length}<small>/ {learnCards.length}</small></span></div>
                  <div><h3>{!learnCards.length ? 'No cards yet.' : dueCards.length ? `${dueCards.length} due today.` : 'All caught up.'}</h3><p>{!learnCards.length ? 'Mark something as Learn in the reader to make a card.' : 'Cards you know well come back less often.'}</p></div></div>
                <div className="goal-footer"><span />{learnCards.length ? `${learnCards.length - dueCards.length} of ${learnCards.length} up to date` : 'Learn marks become flashcards'}</div>
              </section>
              {dueCards.length > 0 && <section className="review-prompt"><span className="review-icon"><Icon name="cards" size={25} /></span><h3>A little refresher?</h3><p>{dueCards.length} {dueCards.length === 1 ? 'card is' : 'cards are'} ready for you.</p><button onClick={() => openReview(dueCards)}>Let’s review<Icon name="arrow" size={16} /></button></section>}
            </aside>
          </div>
          <footer className="page-footer"><span><Icon name="leaf" size={14} />Learning is a journey, not a race.</span><span>Make a little progress. Make it yours.</span></footer>
        </>}

        {page === 'My courses' && <>
          <div className="content-toolbar"><div className="filter-tabs">{['All courses', university, 'My courses'].map(tab => <button className={filter === tab ? 'active' : ''} key={tab} onClick={() => setFilter(tab)}>{tab}{tab === 'All courses' && <span>{courses.length}</span>}</button>)}</div><button className="primary-button" onClick={() => openWorkspace({ action: 'add' })}><Icon name="plus" size={17} />Add a course</button></div>
          <div className="courses-page-grid">{courses.filter(c => filter === 'All courses' || (filter === 'My courses' ? courseOrigin(c) === 'own' : courseOrigin(c) !== 'own')).map((course, index) => <CourseCard key={course.id} course={course} index={index} {...cardProps} />)}
            <button className="new-course-card" onClick={() => openWorkspace({ action: 'add' })}><span><Icon name="plus" size={28} /></span><h3>What’s next for you?</h3><p>Add a course with its slides,<br />exercise sheets and notes.</p><strong>Add a course<Icon name="arrow" size={16} /></strong></button>
          </div>
        </>}

        {page === 'Schedule' && <ScheduleBoard schedule={schedule} changes={changes} week={week} today={today} selectedDay={selectedDay} onSelectDay={setSelectedDay} onOpen={() => openWorkspace({ action: 'schedule' })} />}

        {page === 'My notes' && <>
          <div className="content-toolbar"><span className="muted">{notes.length ? `${notes.length} ${notes.length === 1 ? 'note' : 'notes'} on your marks` : 'No notes yet'}</span><button className="primary-button" onClick={() => openWorkspace()}><Icon name="folder" size={17} />Open the study workspace</button></div>
          <div className="notes-page-grid">{notes.map(m => <button className={`big-note ${markTone(m)}`} key={m.id} onClick={() => openNote(m)}><div><Icon name="note" size={23} /><span className="eyebrow">{markKind(m).toUpperCase()}</span></div><span className="eyebrow">{m.bookTitle || courseName(m.bookId)}</span><h2>{plain(m.note).slice(0, 80)}</h2>{m.text && <p>“{plain(m.text).slice(0, 160)}”</p>}<small>Page {m.page ?? '?'}<Icon name="arrow" size={17} /></small></button>)}</div>
          {!notes.length && <div className="soft-callout"><Icon name="spark" /><span><strong>Your next lightbulb moment is waiting.</strong> In the study workspace, draw a box around part of a slide, then write a note on it.</span><button className="text-link" onClick={() => openWorkspace()}>Open workspace<Icon name="arrow" size={16} /></button></div>}
        </>}

        {page === 'Flashcards' && <section className="flashcards-page"><div className="flashcard-illustration"><span /><Icon name="cards" size={67} /></div>
          <span className="pill-tag">A LITTLE PRACTICE GOES A LONG WAY</span>
          {learnCards.length ? <>
            <h2>{dueCards.length ? <>{dueCards.length} {dueCards.length === 1 ? 'card is' : 'cards are'}<br />ready for you.</> : <>All caught up.<br />Nicely done.</>}</h2>
            <p>{learnCards.length} {learnCards.length === 1 ? 'card' : 'cards'} from your Learn marks.<br />Quick practice here; spaced review is in the study workspace.</p>
            <button className="primary-button" onClick={() => openReview(dueCards.length ? dueCards : learnCards)}>{dueCards.length ? 'Practise the due cards' : 'Practise all cards'}<Icon name="arrow" size={18} /></button>
            <span className="flashcard-duration"><Icon name="clock" size={14} />{(dueCards.length || learnCards.length)} cards · about {Math.max(1, Math.round((dueCards.length || learnCards.length) * 0.5))} min</span>
          </> : <>
            <h2>From “I think I know”<br />to “I’ve got this.”</h2>
            <p>Mark something as <b>Learn</b> on a slide in the study workspace.<br />The AI explains it, and it becomes a flashcard here.</p>
            <button className="primary-button" onClick={() => openWorkspace()}>Open the study workspace<Icon name="arrow" size={18} /></button>
          </>}
          <button className="text-link" onClick={() => openWorkspace()}>Spaced review in the study workspace<Icon name="external" size={14} /></button>
        </section>}
      </main>}
    </div>

    {searchOpen && <div className="search-overlay" onClick={() => setSearchOpen(false)}><section ref={searchDialogRef} className="search-dialog" role="dialog" aria-modal="true" aria-label="Search your courses" onClick={event => event.stopPropagation()}>
      <div className="search-input-row"><Icon name="search" size={22} /><input ref={searchRef} aria-label="Search your courses and files" placeholder="Search your courses and files" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && firstResult) openWorkspace(firstResult) }} /><button className="icon-button" aria-label="Close search" onClick={() => setSearchOpen(false)}><Icon name="close" size={19} /></button></div>
      {searchCourses.length > 0 && <span className="search-label">COURSES</span>}
      {searchCourses.map((course, i) => <button className="search-result" key={course.id} onClick={() => openWorkspace({ course: course.id })}><span className={`note-icon ${TONES[i % TONES.length]}`}><Icon name="book" size={19} /></span><span><strong>{course.title}</strong><small>{course.author}</small></span><Icon name="arrow" size={17} /></button>)}
      {searchItems.length > 0 && <span className="search-label">FILES</span>}
      {searchItems.map(item => <button className="search-result" key={item.id} onClick={() => openWorkspace({ document: item.id })}><span className="note-icon sage"><Icon name="note" size={19} /></span><span><strong>{item.title}</strong><small>{courseName(item.courseId)}</small></span><Icon name="arrow" size={17} /></button>)}
      {!searchCourses.length && !searchItems.length && <p className="no-results">{courses.length ? 'Nothing found. Try another word.' : 'No courses yet. Add one in the study workspace.'}</p>}
      <div className="search-footer">Search inside your slides from the study workspace (⌘K there).<kbd>esc to close</kbd></div>
    </section></div>}

    <dialog ref={dialogRef} aria-label={modal === 'focus' ? 'Focus timer' : modal === 'review' ? 'Flashcard practice' : modal === 'note' ? 'Note' : 'Help'} className={`app-dialog ${modal === 'review' ? 'review-dialog' : ''}`} onClose={() => setModal(null)} onClick={event => { if (event.target === event.currentTarget) setModal(null) }}><button className="dialog-close icon-button" aria-label="Close" onClick={() => setModal(null)}><Icon name="close" /></button>
      {modal === 'focus' && <div className="focus-modal"><span className="modal-icon"><Icon name="leaf" size={28} /></span><span className="eyebrow">ONE THING AT A TIME</span><h2>{seconds === 0 ? 'A little progress. Well done.' : 'A little room to focus.'}</h2><p>{seconds === 0 ? 'Take a breath. You’ve earned a little pause.' : 'Settle in. Take a breath. The rest can wait.'}</p><div className={`focus-timer ${running ? 'running' : ''}`}>{String(Math.floor(seconds / 60)).padStart(2, '0')}<span>:</span>{String(seconds % 60).padStart(2, '0')}</div><button className="primary-button" onClick={() => { if (!seconds) setSeconds(1500); setRunning(value => !value) }}><Icon name={running ? 'pause' : 'play'} size={17} />{running ? 'Pause for a moment' : seconds === 1500 ? 'Begin your focus session' : seconds === 0 ? 'Start a fresh session' : 'Keep going'}</button><button className="text-link" onClick={() => { setRunning(false); setSeconds(1500) }}>Reset session</button><small>Your timer keeps going while you study.</small></div>}
      {modal === 'help' && <div className="help-modal"><span className="modal-icon"><Icon name="spark" size={27} /></span><span className="eyebrow">WELCOME TO STUDIES</span><h2>A thoughtful place to learn.</h2><p>A few things to help you feel at home.</p><div className="help-steps">
        <div><Icon name="book" /><span><strong>Add your courses</strong><p>In the study workspace, add a course with its slides and exercise sheets. The AI fills in the details.</p></span></div>
        <div><Icon name="target" /><span><strong>Mark what matters</strong><p>Draw a box on a slide and choose Unclear, Learn or Exam. The AI explains Unclear marks; Learn marks become flashcards.</p></span></div>
        <div><Icon name="calendar" /><span><strong>Add your timetable</strong><p>Upload it once (a PDF, screenshot or text) and your week shows up on the Overview and Schedule pages.</p></span></div>
        <div><Icon name="settings" /><span><strong>Connect an AI</strong><p>Under Account, AI and usage (your initials, bottom left), choose a provider and paste your key.</p></span></div>
      </div><button className="primary-button" onClick={() => setModal(null)}>Make yourself at home<Icon name="arrow" size={17} /></button></div>}
      {modal === 'note' && selectedNote && <article className="note-modal"><span className={`note-icon ${markTone(selectedNote)}`}><Icon name="note" size={24} /></span><span className="eyebrow">{(selectedNote.bookTitle || courseName(selectedNote.bookId)).toUpperCase()} · PAGE {selectedNote.page ?? '?'}</span><p>{plain(selectedNote.note)}</p>{selectedNote.text && <blockquote>{plain(selectedNote.text)}</blockquote>}<div className="note-modal-footer"><small>{markKind(selectedNote)} mark</small><button className="text-link" onClick={() => { setModal(null); openWorkspace({ document: selectedNote.bookId }) }}>Open the slide<Icon name="arrow" size={16} /></button></div></article>}
      {modal === 'review' && cards.length > 0 && <div className="review-modal"><span className="eyebrow">QUICK PRACTICE</span><div className="review-meta"><span>Your Learn marks</span><strong>{Math.min(cardIndex + 1, cards.length)} / {cards.length}</strong></div><div className="progress-track"><span style={{ width: `${reviewed.length / cards.length * 100}%` }} /></div>
        {reviewed.length >= cards.length ? <div className="review-complete"><span className="modal-icon"><Icon name="check" size={30} /></span><h2>A little wiser already.</h2><p>You went through all {cards.length} {cards.length === 1 ? 'card' : 'cards'}.<br />For spaced review, use the study workspace.</p><button className="primary-button" onClick={() => openReview(cards)}>Go around again<Icon name="arrow" size={17} /></button></div> : <>
          <button className={`study-flashcard ${flipped ? 'is-flipped' : ''}`} onClick={() => setFlipped(v => !v)}><span className="eyebrow">{(cards[cardIndex].bookTitle || courseName(cards[cardIndex].bookId)).toUpperCase()} · PAGE {cards[cardIndex].page ?? '?'}</span><h2>{flipped ? plain(cards[cardIndex].ai).replace(/^(Definition|Theorem|Formula|Method)\.?\s*/i, '') : plain(cards[cardIndex].text) || `What did you mark on page ${cards[cardIndex].page}?`}</h2><small><Icon name="cards" size={16} />{flipped ? 'Click to see the front' : 'Think it through. Click to reveal.'}</small></button>
          <div className="review-controls">{flipped ? <><button className="secondary-button" onClick={() => { setFlipped(false); setCardIndex(v => (v + 1) % cards.length) }}>A little more practice</button><button className="primary-button" onClick={() => { const id = cards[cardIndex].id; setReviewed(v => v.includes(id) ? v : [...v, id]); setFlipped(false); setCardIndex(v => (v + 1) % cards.length) }}>Got it<Icon name="check" size={17} /></button></> : <button className="primary-button" onClick={() => setFlipped(true)}>Reveal answer<Icon name="arrow" size={17} /></button>}</div>
        </>}</div>}
    </dialog>
    {running && modal !== 'focus' && <button className="floating-timer" onClick={() => setModal('focus')}><span className="pulsing-dot" /><Icon name="leaf" size={17} />Focus time<span>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span></button>}
  </div>
}

const HOUR_PX = 76

function CourseCard({ course, index, itemsOf, university, onOpen }: { course: StudyRecord; index: number; itemsOf: (id: string) => StudyRecord[]; university: string; onOpen: (id: string) => void }) {
  const own = courseOrigin(course) === 'own'
  const list = itemsOf(course.id)
  const progress = courseProgress(list)
  return <button className="course-card" onClick={() => onOpen(course.id)}>
    <CourseArt tone={TONES[index % TONES.length]} label={String(index + 1).padStart(2, '0')} />
    <div className="course-card-body">
      <div className="course-eyebrow"><span>{own ? 'MY COURSE' : university.toUpperCase()}</span><Icon name="arrow" size={17} /></div>
      <h3 title={course.title}>{course.title}</h3><p>{course.author || (own ? 'Your own course' : '\u00a0')}</p>
      <div className="course-progress"><span>{progress ? `${progress}% read` : 'Not started yet'}</span><span><Icon name="folder" size={13} />{list.length} {list.length === 1 ? 'file' : 'files'}</span></div>
      <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
    </div>
  </button>
}

function NoteRow({ m, courseName, onOpen }: { m: Mark; courseName: (id?: string) => string; onOpen: (m: Mark) => void }) {
  return <button className="recent-note" onClick={() => onOpen(m)}>
    <span className={`note-icon ${markTone(m)}`}><Icon name="note" size={19} /></span>
    <span><strong>{plain(m.note).slice(0, 90)}</strong><small>{m.bookTitle || courseName(m.bookId) || 'A document'}<span>·</span>page {m.page ?? '?'}</small></span>
    <Icon name="chevron" size={16} />
  </button>
}

function ScheduleBoard({ schedule, changes, week, today, selectedDay, onSelectDay, onOpen }: { schedule: Schedule; changes: Change[]; week: Date[]; today: Date; selectedDay: Date; onSelectDay: (d: Date) => void; onOpen: () => void }) {
  if (!schedule.slots.length) return <section className="flashcards-page"><div className="flashcard-illustration"><span /><Icon name="calendar" size={67} /></div><span className="pill-tag">A LITTLE STRUCTURE</span><h2>No timetable yet.</h2><p>Upload your timetable once, as a PDF, a screenshot or text.<br />The AI reads it and builds your week.</p><button className="primary-button" onClick={onOpen}>Add your timetable<Icon name="arrow" size={18} /></button></section>
  const byDay = new Map(week.map(d => [d.toDateString(), occurrencesOn(schedule, changes, d)]))
  const days = week.filter(d => d.getDay() >= 1 && d.getDay() <= 5 || byDay.get(d.toDateString())!.length > 0)
  const all = [...byDay.values()].flat().map(o => o.slot).concat(schedule.slots)
  const start = Math.max(0, Math.floor(Math.min(...all.map(s => s.s), 9)))
  const end = Math.min(24, Math.ceil(Math.max(...all.map(s => s.e), start + 6)))
  const hours = Array.from({ length: end - start }, (_, i) => start + i)
  const range = `${week[0].toLocaleDateString(undefined, { month: 'long', day: 'numeric' })} – ${week[6].toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}`
  return <>
    <div className="content-toolbar"><div><h2 className="schedule-month">This week</h2><p className="muted">{range}</p></div><button className="secondary-button" onClick={onOpen}>Manage your timetable<Icon name="external" size={15} /></button></div>
    <div className="schedule-board" style={{ gridTemplateColumns: `55px repeat(${days.length}, minmax(0, 1fr))` }}>
      <div className="schedule-time-column"><div className="schedule-day-header" />{hours.map(h => <span key={h}>{hhmm(h)}</span>)}</div>
      {days.map(d => <div className={`schedule-day ${selectedDay.toDateString() === d.toDateString() ? 'selected-day' : ''} ${today.toDateString() === d.toDateString() ? 'is-today' : ''}`} key={d.toDateString()}>
        <button className="schedule-day-header" onClick={() => onSelectDay(d)} aria-pressed={selectedDay.toDateString() === d.toDateString()}><small>{DAY_LONG[d.getDay()]}</small><strong>{d.getDate()}</strong></button>
        <div className="schedule-hours" style={{ height: hours.length * HOUR_PX }}>{hours.map(h => <span key={h} />)}
          {byDay.get(d.toDateString())!.map(({ slot, status }, i) => <button key={i} className={`schedule-block ${takesPlace({ slot, status, note: '' }) ? '' : 'is-off'}`} onClick={onOpen} style={{ top: (slot.s - start) * HOUR_PX + 4, height: Math.max(36, (slot.e - slot.s) * HOUR_PX - 8), color: schedule.courses[slot.c]?.color }}>
            <span>{hhmm(slot.s)} – {hhmm(slot.e)}{status && status !== 'changed' ? ` · ${STATUS_LABEL[status]}` : ''}</span><strong>{schedule.courses[slot.c]?.name}</strong><small>{[slot.what, slot.room].filter(Boolean).join(' · ')}</small>
          </button>)}
        </div>
      </div>)}
    </div>
  </>
}

export default App
