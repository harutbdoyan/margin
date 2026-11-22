import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { demoLibrary, demoNotes, flashcards, readLibrary } from './study-data'
import type { StudyRecord } from './study-data'

type Page = 'Overview' | 'My courses' | 'Schedule' | 'My notes' | 'Flashcards' | 'Study workspace'
type IconName = 'grid' | 'book' | 'calendar' | 'note' | 'cards' | 'folder' | 'search' | 'bell' | 'chevron' | 'arrow' | 'plus' | 'clock' | 'check' | 'close' | 'play' | 'pause' | 'spark' | 'help' | 'settings' | 'logout' | 'target' | 'trend' | 'menu' | 'external' | 'leaf'

function Icon({ name, size = 20, ...props }: { name: IconName; size?: number; className?: string }) {
  const paths: Record<IconName, ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
    book: <><path d="M12 5v16M3 4c4-1 6 0 9 2 3-2 5-3 9-2v15c-4-1-6 0-9 2-3-2-5-3-9-2Z" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4m10-4v4M3 11h18M7 15h2m6 0h2m-10 3h2" /></>,
    note: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z" /><path d="M14 3v6h6M8 13h8m-8 4h5" /></>,
    cards: <><rect x="7" y="7" width="14" height="14" rx="2.5" /><path d="M16 3H5a2 2 0 0 0-2 2v11m11-5v6m-3-3h6" /></>,
    folder: <path d="M3 7V5a2 2 0 0 1 2-2h5l3 4h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />,
    search: <><circle cx="10.7" cy="10.7" r="6.7" /><path d="m16 16 4.5 4.5" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
    chevron: <path d="m9 5 7 7-7 7" />,
    arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
    plus: <path d="M12 5v14M5 12h14" />,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    play: <path d="m9 5 11 7-11 7Z" />,
    pause: <><path d="M8 5v14m8-14v14" /></>,
    spark: <><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z" /><path d="m20 2 1 2m-3 0 3-1" /></>,
    help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 0 1 5 .4c0 1.6-2.5 2-2.5 3.6m0 3h.01" /></>,
    settings: <><path d="m9 3-.6 3-2.8 1-2.4 2 2 2v3l-2 2 2.4 2 2.8 1L9 22h6l.6-3 2.8-1 2.4-2-2-2v-3l2-2-2.4-2-2.8-1L15 3Z" /><circle cx="12" cy="12.5" r="3" /></>,
    logout: <><path d="M10 4H5v16h5m4-13 5 5-5 5m-5-5h10" /></>,
    target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
    trend: <path d="m3 17 6-6 4 4 8-10m-6 0h6v6" />,
    menu: <path d="M4 6h16M4 12h16M4 18h16" />,
    external: <><path d="M14 3h7v7m0-7L10 14m0-11H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5" /></>,
    leaf: <><path d="M20 3C9 2 3 7 5 14s15 8 15-11ZM5 21 16 9" /></>,
  }
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths[name]}</svg>
}

function CourseArt({ tone = 'blue', small = false }: { tone?: string; small?: boolean }) {
  return <div className={`course-art ${tone} ${small ? 'small' : ''}`} aria-hidden="true">
    <span className="art-grid" />
    {tone === 'blue' ? <div className="orbit-art"><i /><i /><i /><span /></div>
      : tone === 'peach' ? <div className="shape-art"><i /><i /><i /></div>
      : tone === 'sage' ? <div className="arch-art"><i /><i /><i /><i /></div>
      : <div className="research-art"><i /><i /><i /></div>}
    <span className="art-index">{tone === 'blue' ? '01' : tone === 'peach' ? '02' : tone === 'sage' ? '03' : '04'} / EXPLORE</span>
  </div>
}

const nav: { page: Page; icon: IconName; badge?: string }[] = [
  { page: 'Overview', icon: 'grid' }, { page: 'My courses', icon: 'book', badge: '4' },
  { page: 'Schedule', icon: 'calendar' }, { page: 'My notes', icon: 'note' },
  { page: 'Flashcards', icon: 'cards' },
]
const timetable = [
  { time: '09:00', end: '10:30', title: 'Cognitive Psychology', type: 'Lecture', location: 'Room B.204', tone: 'blue' },
  { time: '11:00', end: '12:30', title: 'Design Principles', type: 'Workshop', location: 'Design studio', tone: 'peach' },
  { time: '14:00', end: '15:00', title: 'A little time to focus', type: 'Personal study', location: 'Your space', tone: 'sage' },
]

function App() {
  const [page, setPage] = useState<Page>('Overview')
  const [library, setLibrary] = useState<StudyRecord[]>(readLibrary)
  const [mobileNav, setMobileNav] = useState(false)
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [notifications, setNotifications] = useState(false)
  const [profile, setProfile] = useState(false)
  const [modal, setModal] = useState<'focus' | 'help' | 'review' | 'note' | null>(null)
  const [selectedNote, setSelectedNote] = useState(demoNotes[0])
  const [cardIndex, setCardIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [reviewed, setReviewed] = useState<number[]>([])
  const [filter, setFilter] = useState('All courses')
  const [selectedDay, setSelectedDay] = useState(2)
  const [seconds, setSeconds] = useState(25 * 60)
  const [running, setRunning] = useState(false)
  const [workspace, setWorkspace] = useState({ course: '', action: '', document: '' })
  const [workspaceKey, setWorkspaceKey] = useState(0)
  const searchRef = useRef<HTMLInputElement>(null)
  const searchDialogRef = useRef<HTMLElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const courses = library.filter(item => item.kind === 'course')
  const isDemo = courses.some(course => course.id.startsWith('demo-'))

  window.studyPreviewLibrary = demoLibrary

  useEffect(() => {
    const update = () => setLibrary(readLibrary())
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
        event.preventDefault()
        setSearchOpen(value => !value)
      }
      if (event.key === 'Escape') { setSearchOpen(false); setMobileNav(false); setNotifications(false); setProfile(false) }
    }
    window.addEventListener('storage', update)
    window.addEventListener('keydown', shortcut)
    return () => { window.removeEventListener('storage', update); window.removeEventListener('keydown', shortcut) }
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
    if (modal) dialogRef.current?.showModal()
    else dialogRef.current?.close()
  }, [modal])
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setSeconds(value => {
      if (value <= 1) { setRunning(false); return 0 }
      return value - 1
    }), 1000)
    return () => window.clearInterval(timer)
  }, [running])

  function navigate(next: Page) {
    setPage(next); setMobileNav(false); setQuery(''); setSearchOpen(false)
    setNotifications(false); setProfile(false)
  }
  function openWorkspace(course = '', action = '', document = '') {
    setWorkspace({ course, action, document })
    setWorkspaceKey(value => value + 1)
    navigate('Study workspace')
  }
  function openReview() { setCardIndex(0); setFlipped(false); setReviewed([]); setModal('review') }
  const searchResults = courses.filter(course => course.title.toLowerCase().includes(query.toLowerCase()))
  const date = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })

  function CourseCard({ course, index }: { course: StudyRecord; index: number }) {
    const progress = Number(course.previewProgress || 0)
    const materials = library.filter(record => record.courseId === course.id)
    return <button className="course-card" onClick={() => openWorkspace(course.id)}>
      <CourseArt tone={course.previewTone || ['blue', 'peach', 'sage', 'lavender'][index % 4]} />
      <div className="course-card-body">
        <div className="course-eyebrow"><span>{course.origin === 'own' ? 'SELF-PACED' : 'FALL SEMESTER'}</span><Icon name="arrow" size={17} /></div>
        <h3>{course.title}</h3><p>{course.author || 'Your personal course'}</p>
        <div className="course-progress"><span>{progress ? `${progress}% complete` : 'Ready when you are'}</span><span><Icon name="folder" size={13} />{materials.length} materials</span></div>
        <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
      </div>
    </button>
  }

  return <div className="app-shell">
    {mobileNav && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}
    <aside className={`sidebar ${mobileNav ? 'mobile-open' : ''}`}>
      <a href="#" className="wordmark" onClick={event => { event.preventDefault(); navigate('Overview') }}><span className="brand-symbol"><i /><i /><i /><i /></span>studies<span className="wordmark-dot">.</span></a>
      <button className="workspace-switch" onClick={() => setProfile(value => !value)}><span className="workspace-avatar">S</span><span><strong>Personal workspace</strong><small>A little more curious.</small></span><Icon name="chevron" size={15} /></button>
      <div className="nav-label">WORKSPACE</div>
      <nav aria-label="Main navigation">{nav.map(item => <button key={item.page} className={`nav-item ${page === item.page ? 'active' : ''}`} onClick={() => item.page === 'Flashcards' ? navigate('Flashcards') : navigate(item.page)}><Icon name={item.icon} /><span>{item.page}</span>{item.badge && <span className="nav-count">{courses.length}</span>}{item.page === 'Flashcards' && <span className="new-dot" />}</button>)}</nav>
      <div className="nav-divider" />
      <div className="nav-label">YOUR LIBRARY</div>
      <button className={`nav-item ${page === 'Study workspace' ? 'active' : ''}`} onClick={() => openWorkspace()}><Icon name="folder" /><span>Study workspace</span><Icon name="external" size={14} /></button>
      <button className="nav-item add-course-nav" onClick={() => openWorkspace('', 'add')}><Icon name="plus" /><span>Add a course</span></button>
      <div className="sidebar-bottom">
        <div className="focus-prompt"><span className="focus-symbol"><Icon name="leaf" size={23} /></span><strong>Find your flow.</strong><p>A little focus goes a long way.</p><button onClick={() => setModal('focus')}>{running ? 'Back to your session' : 'Start a focus session'}<Icon name="arrow" size={15} /></button></div>
        <button className="nav-item help-button" onClick={() => setModal('help')}><Icon name="help" /><span>A little help?</span><Icon name="external" size={14} /></button>
        <button className="profile-button" onClick={() => setProfile(value => !value)} aria-expanded={profile}><span className="user-avatar">JL</span><span><strong>Your learning space</strong><small>Personal account</small></span><Icon name="chevron" size={15} /></button>
      </div>
      {profile && <div className="profile-popover"><strong>Make yourself at home.</strong><p>This is your browser-only study workspace. Account sync and AI are not connected.</p><button onClick={() => { setProfile(false); setModal('help') }}><Icon name="help" size={17} /> Explore your workspace</button></div>}
    </aside>

    <div className="main-shell">
      <header className="topbar">
        <div className="breadcrumb"><button className="mobile-menu icon-button" aria-label="Open navigation" onClick={() => setMobileNav(true)}><Icon name="menu" /></button><span>Workspace</span><Icon name="chevron" size={13} /><strong>{page}</strong></div>
        <div className="topbar-actions"><button className="global-search" onClick={() => setSearchOpen(true)}><Icon name="search" size={17} /><span>Search anything...</span><kbd>⌘ K</kbd></button><span className="topbar-divider" /><div className="notification-wrap"><button className="icon-button notification-button" aria-label="View notifications" aria-expanded={notifications} onClick={() => setNotifications(value => !value)}><Icon name="bell" /><i /></button>{notifications && <div className="notification-popover"><div className="popover-heading">Your gentle reminders <span>2 new</span></div><p><span className="reminder-dot" /><span><strong>Make time for what matters</strong><small>Try a 25-minute focus session today.</small></span></p><p><span className="reminder-dot peach" /><span><strong>A fresh perspective awaits</strong><small>Your sample flashcards are ready to review.</small></span></p><button onClick={() => { setNotifications(false); openReview() }}>Review flashcards <Icon name="arrow" size={16} /></button></div>}</div><button className="top-avatar" aria-label="Workspace information" onClick={() => setProfile(value => !value)}>JL</button></div>
      </header>

      {page === 'Study workspace' ? <div className="legacy-workspace"><div className="workspace-notice"><span><span className="status-dot" />Your reading room</span><small>Browser-only · AI and account sync are not connected</small><button onClick={() => navigate('Overview')}>Back to overview<Icon name="arrow" size={15} /></button></div><iframe key={workspaceKey} src={`/app.html?section=courses&course=${encodeURIComponent(workspace.course)}&action=${encodeURIComponent(workspace.action)}&document=${encodeURIComponent(workspace.document)}`} title="Course materials and document reader" /></div> :
      <main className="page-content">
        <div className="page-heading"><div><div className="eyebrow">{page === 'Overview' ? 'A LITTLE PROGRESS, EVERY DAY' : 'MAKE SPACE FOR WHAT MATTERS'}</div><h1>{page === 'Overview' ? 'Your space to grow.' : page === 'My courses' ? 'Follow your curiosity.' : page === 'Schedule' ? 'A little structure. More possibility.' : page === 'My notes' ? 'Ideas worth keeping.' : 'Small cards. Lasting knowledge.'}</h1><p>{page === 'Overview' ? 'Pick up where you left off. Something good is taking shape.' : page === 'My courses' ? 'All the things you’re learning, thoughtfully in one place.' : page === 'Schedule' ? 'Make time for your classes, your focus, and yourself.' : page === 'My notes' ? 'Your thoughts, connections, and lightbulb moments.' : 'A few minutes of practice make a world of difference.'}</p></div><div className="heading-meta">{isDemo && <span className="demo-badge"><span />Sample workspace</span>}<span className="date-label"><Icon name="calendar" size={15} />{date}</span></div></div>

        {page === 'Overview' && <>
          <div className="overview-layout">
            <div className="overview-main">
              <section className="welcome-banner"><div className="welcome-copy"><span className="pill-tag"><span />YOUR NEXT CHAPTER</span><h2>Big ideas start with<br />a little <em>curiosity.</em></h2><p>You don’t have to learn it all today.<br />Just take the next step.</p><button className="primary-button" onClick={() => { const course = courses[0]; if (course) openWorkspace(course.id, '', `${course.id}-reading-0`); else openWorkspace('', 'add') }}>Let’s keep learning<Icon name="arrow" size={17} /></button></div><div className="growth-art" aria-hidden="true"><span className="art-sun" /><span className="orbit orbit-one" /><span className="orbit orbit-two" /><span className="growth-stem" /><span className="growth-leaf leaf-one" /><span className="growth-leaf leaf-two" /><span className="growth-leaf leaf-three" /><span className="art-spark one"><Icon name="spark" size={24} /></span><span className="art-spark two"><Icon name="spark" size={16} /></span><span className="growth-caption">GROW AT YOUR OWN PACE</span></div></section>
              <div className="stats-row">
                <div className="stat"><span className="stat-icon sage"><Icon name="book" size={21} /></span><div><strong>{courses.length}<small>courses</small></strong><p>Curiosity in motion</p></div></div>
                <div className="stat"><span className="stat-icon peach"><Icon name="clock" size={21} /></span><div><strong>{isDemo ? '12.5' : '0'}<small>hrs</small><span className="stat-trend"><Icon name="trend" size={12} />18%</span></strong><p>Learning this week</p></div></div>
                <div className="stat"><span className="stat-icon lavender"><Icon name="note" size={21} /></span><div><strong>{isDemo ? '24' : '0'}<small>notes</small></strong><p>Little sparks of insight</p></div></div>
              </div>
              <section className="course-section"><div className="section-heading"><h2>Keep the momentum</h2><button className="text-link" onClick={() => navigate('My courses')}>All courses<Icon name="arrow" size={16} /></button></div><div className="course-grid">{courses.slice(0, 3).map((course, index) => <CourseCard key={course.id} course={course} index={index} />)}{!courses.length && <button className="empty-add" onClick={() => openWorkspace('', 'add')}><Icon name="plus" /> Start your first course</button>}</div></section>
              <section className="notes-section"><div className="section-heading"><h2>A few recent thoughts</h2><button className="text-link" onClick={() => navigate('My notes')}>All notes<Icon name="arrow" size={16} /></button></div><div className="recent-notes">{demoNotes.slice(0, 2).map(note => <button className="recent-note" key={note.id} onClick={() => { setSelectedNote(note); setModal('note') }}><span className={`note-icon ${note.tone}`}><Icon name="note" size={19} /></span><span><strong>{note.title}</strong><small>{note.course}<span>·</span>{note.date}</small></span><Icon name="chevron" size={16} /></button>)}</div></section>
            </div>
            <aside className="overview-rail">
              <section className="today-card"><div className="section-heading"><h2>Your day, at a glance</h2><span className="today-dot" /></div><div className="week-strip">{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, index) => <button key={index} className={selectedDay === index ? 'selected' : ''} onClick={() => setSelectedDay(index)} aria-label={`Show ${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][index]}`}><span>{day}</span><strong>{16 + index}</strong>{index === selectedDay && <i />}</button>)}</div><div className="day-caption">{selectedDay > 4 ? 'A little breathing room' : `${selectedDay === 2 ? 'TODAY' : ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'][selectedDay]}’S PLAN`}<span>{selectedDay > 4 ? 'No classes' : '3 activities'}</span></div><div className="agenda">{selectedDay > 4 ? <div className="weekend-message"><Icon name="leaf" size={29} /><p>Rest is part of the process.<br />Make a little time for yourself.</p></div> : timetable.map((event, index) => <button className={`agenda-event ${event.tone}`} key={event.time} onClick={() => index === 2 ? setModal('focus') : openWorkspace(courses[index]?.id)}><span className="event-time">{event.time}<span className="event-line" /></span><span className="event-content"><small>{event.type} · {event.time} – {event.end}</small><strong>{event.title}</strong><span>{event.location}</span></span></button>)}</div><button className="rail-link" onClick={() => navigate('Schedule')}>View full schedule<Icon name="arrow" size={16} /></button></section>
              <section className="weekly-goal"><div className="goal-top"><span><Icon name="target" size={19} />A little, consistently</span><Icon name="spark" size={18} /></div><div className="goal-body"><div className="goal-ring"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="33" /><circle cx="40" cy="40" r="33" strokeDasharray="207.3" strokeDashoffset="62.2" /></svg><span>7<small>/ 10 hrs</small></span></div><div><h3>You’re showing up.</h3><p>70% of your weekly goal.<br />Every little bit counts.</p></div></div><div className="goal-footer"><span />3 more hours to your weekly goal</div></section>
              <section className="review-prompt"><span className="review-icon"><Icon name="cards" size={25} /></span><h3>A little refresher?</h3><p>Make those good ideas stick.<br />Your flashcards are ready for you.</p><button onClick={openReview}>Let’s review<Icon name="arrow" size={16} /></button></section>
            </aside>
          </div>
          <footer className="page-footer"><span><Icon name="leaf" size={14} />Learning is a journey, not a race.</span><span>Make a little progress. Make it yours.</span></footer>
        </>}

        {page === 'My courses' && <><div className="content-toolbar"><div className="filter-tabs">{['All courses', 'University', 'Self-paced'].map(tab => <button className={filter === tab ? 'active' : ''} key={tab} onClick={() => setFilter(tab)}>{tab}{tab === 'All courses' && <span>{courses.length}</span>}</button>)}</div><button className="primary-button" onClick={() => openWorkspace('', 'add')}><Icon name="plus" size={17} />Add a course</button></div><div className="courses-page-grid">{courses.filter(course => filter === 'All courses' || (filter === 'Self-paced' ? course.origin === 'own' : course.origin !== 'own')).map((course, index) => <CourseCard key={course.id} course={course} index={index} />)}<button className="new-course-card" onClick={() => openWorkspace('', 'add')}><span><Icon name="plus" size={28} /></span><h3>What’s next for you?</h3><p>A new topic. A fresh perspective.<br />There’s always room to grow.</p><strong>Create a course<Icon name="arrow" size={16} /></strong></button></div></>}

        {page === 'Schedule' && <><div className="content-toolbar"><div><h2 className="schedule-month">Your sample week</h2><p className="muted">September 16 – 22 · Sample timetable</p></div><button className="secondary-button" onClick={() => openWorkspace('', 'schedule')}>Manage your timetable<Icon name="external" size={15} /></button></div><div className="schedule-board"><div className="schedule-time-column"><div className="schedule-day-header">GMT +1</div>{['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00'].map(time => <span key={time}>{time}</span>)}</div>{['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((day, index) => <div className={`schedule-day ${selectedDay === index ? 'selected-day' : ''}`} key={day}><button className="schedule-day-header" onClick={() => setSelectedDay(index)}><small>{day}</small><strong>{16 + index}</strong></button><div className="schedule-hours">{Array.from({ length: 7 }, (_, i) => <span key={i} />)}{(index === 1 || index === 3 ? [timetable[1], timetable[2]] : timetable).map((event, i) => <button key={event.title} className={`schedule-block ${event.tone}`} style={{ top: `${(Number(event.time.split(':')[0]) - 9) * 76 + 8}px`, height: i === 2 ? '66px' : '103px' }} onClick={() => event.type === 'Personal study' ? setModal('focus') : openWorkspace(courses[event.tone === 'blue' ? 0 : 1]?.id)}><span>{event.time} – {event.end}</span><strong>{event.title}</strong><small>{event.location}</small></button>)}</div></div>)}</div></>}

        {page === 'My notes' && <><div className="content-toolbar"><span className="muted">A little collection of sample thoughts</span><button className="primary-button" onClick={() => openWorkspace()}><Icon name="plus" size={17} />Open your study notes</button></div><div className="notes-page-grid">{demoNotes.map(note => <button className={`big-note ${note.tone}`} key={note.id} onClick={() => { setSelectedNote(note); setModal('note') }}><div><Icon name="note" size={23} /><Icon name="external" size={16} /></div><span className="eyebrow">{note.course}</span><h2>{note.title}</h2><p>{note.text}</p><small>{note.date}<Icon name="arrow" size={17} /></small></button>)}</div><div className="soft-callout"><Icon name="spark" /><span><strong>Your next lightbulb moment is waiting.</strong> Open any course material to highlight a passage and make a note.</span><button className="text-link" onClick={() => openWorkspace()}>Open workspace<Icon name="arrow" size={16} /></button></div></>}

        {page === 'Flashcards' && <section className="flashcards-page"><div className="flashcard-illustration"><span /><Icon name="cards" size={67} /></div><span className="pill-tag">A LITTLE PRACTICE GOES A LONG WAY</span><h2>From “I think I know”<br />to “I’ve got this.”</h2><p>Build confidence, one small question at a time.<br />Explore four sample cards from your learning space.</p><button className="primary-button" onClick={openReview}>Start a quick review<Icon name="arrow" size={18} /></button><span className="flashcard-duration"><Icon name="clock" size={14} />4 cards · about 2 minutes</span><button className="text-link" onClick={() => openWorkspace()}>Review your own materials<Icon name="external" size={14} /></button></section>}
      </main>}
    </div>

    {searchOpen && <div className="search-overlay" onClick={() => setSearchOpen(false)}><section ref={searchDialogRef} className="search-dialog" role="dialog" aria-modal="true" aria-label="Search your workspace" onClick={event => event.stopPropagation()}><div className="search-input-row"><Icon name="search" size={22} /><input ref={searchRef} placeholder="Where would your curiosity take you?" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && searchResults[0]) openWorkspace(searchResults[0].id) }} /><button className="icon-button" aria-label="Close search" onClick={() => setSearchOpen(false)}><Icon name="close" size={19} /></button></div><span className="search-label">YOUR COURSES</span>{searchResults.length ? searchResults.map(course => <button className="search-result" key={course.id} onClick={() => openWorkspace(course.id)}><span className={`note-icon ${course.previewTone || 'sage'}`}><Icon name="book" size={19} /></span><span><strong>{course.title}</strong><small>{course.author}</small></span><Icon name="arrow" size={17} /></button>) : <p className="no-results">No courses found. Try another word, or add a new course.</p>}<div className="search-footer">A little curiosity opens a lot of doors.<kbd>esc to close</kbd></div></section></div>}

    <dialog ref={dialogRef} aria-label={modal === 'focus' ? 'Focus timer' : modal === 'review' ? 'Flashcard review' : modal === 'note' ? 'Sample note' : 'Workspace guide'} className={`app-dialog ${modal === 'review' ? 'review-dialog' : ''}`} onCancel={() => setModal(null)} onClick={event => { if (event.target === event.currentTarget) setModal(null) }}><button className="dialog-close icon-button" aria-label="Close dialog" onClick={() => setModal(null)}><Icon name="close" /></button>
      {modal === 'focus' && <div className="focus-modal"><span className="modal-icon"><Icon name="leaf" size={28} /></span><span className="eyebrow">ONE THING AT A TIME</span><h2>{seconds === 0 ? 'A little progress. Well done.' : 'A little room to focus.'}</h2><p>{seconds === 0 ? 'Take a breath. You’ve earned a little pause.' : 'Settle in. Take a breath. The rest can wait.'}</p><div className={`focus-timer ${running ? 'running' : ''}`}>{String(Math.floor(seconds / 60)).padStart(2, '0')}<span>:</span>{String(seconds % 60).padStart(2, '0')}</div><button className="primary-button" onClick={() => { if (!seconds) setSeconds(1500); setRunning(value => !value) }}><Icon name={running ? 'pause' : 'play'} size={17} />{running ? 'Pause for a moment' : seconds === 1500 ? 'Begin your focus session' : seconds === 0 ? 'Start a fresh session' : 'Keep going'}</button><button className="text-link" onClick={() => { setRunning(false); setSeconds(1500) }}>Reset session</button><small>Your timer keeps going while you explore your workspace.</small></div>}
      {modal === 'help' && <div className="help-modal"><span className="modal-icon"><Icon name="spark" size={27} /></span><span className="eyebrow">WELCOME TO STUDIES</span><h2>A thoughtful place to learn.</h2><p>A few small things to help you feel at home.</p><div className="help-steps"><div><Icon name="book" /><span><strong>Follow your curiosity</strong><p>Open a course to explore its readings, or add your own PDFs and lecture notes.</p></span></div><div><Icon name="note" /><span><strong>Make it meaningful</strong><p>Highlight, annotate, and connect ideas in the reading room.</p></span></div><div><Icon name="leaf" /><span><strong>Find your rhythm</strong><p>Use focus sessions and flashcards to make a little progress each day.</p></span></div></div><div className="help-preview-note">You’re exploring a sample workspace. The original study tools use this browser’s storage. AI, sign-in, and cloud sync are not connected.</div><button className="primary-button" onClick={() => setModal(null)}>Make yourself at home<Icon name="arrow" size={17} /></button></div>}
      {modal === 'note' && <article className="note-modal"><span className={`note-icon ${selectedNote.tone}`}><Icon name="note" size={24} /></span><span className="eyebrow">{selectedNote.course}</span><h2>{selectedNote.title}</h2><p>{selectedNote.text}</p><blockquote>What could this connect to?</blockquote><p className="muted">Leave a little space for the next idea.</p><div className="note-modal-footer"><small>Sample note · {selectedNote.date.toLowerCase()}</small><button className="text-link" onClick={() => { setModal(null); openWorkspace() }}>Open your notes<Icon name="arrow" size={16} /></button></div></article>}
      {modal === 'review' && <div className="review-modal"><span className="eyebrow">A LITTLE REFRESHER</span><div className="review-meta"><span>Sample collection</span><strong>{Math.min(cardIndex + 1, flashcards.length)} / {flashcards.length}</strong></div><div className="progress-track"><span style={{ width: `${cardIndex / flashcards.length * 100}%` }} /></div>{reviewed.length >= flashcards.length ? <div className="review-complete"><span className="modal-icon"><Icon name="check" size={30} /></span><h2>A little wiser already.</h2><p>You reviewed all four cards.<br />Let those ideas settle in.</p><button className="primary-button" onClick={openReview}>Go around again<Icon name="arrow" size={17} /></button></div> : <><button className={`study-flashcard ${flipped ? 'is-flipped' : ''}`} onClick={() => setFlipped(value => !value)}><span className="eyebrow">{flashcards[cardIndex].course}</span><h2>{flipped ? flashcards[cardIndex].answer : flashcards[cardIndex].question}</h2><small><Icon name="cards" size={16} />{flipped ? 'Click to see the question' : 'Think it through. Click to reveal.'}</small></button><div className="review-controls">{flipped ? <><button className="secondary-button" onClick={() => { setFlipped(false); setCardIndex(value => (value + 1) % flashcards.length) }}>A little more practice</button><button className="primary-button" onClick={() => { setReviewed(value => value.includes(cardIndex) ? value : [...value, cardIndex]); setFlipped(false); setCardIndex(value => (value + 1) % flashcards.length) }}>Got it<Icon name="check" size={17} /></button></> : <button className="primary-button" onClick={() => setFlipped(true)}>Reveal answer<Icon name="arrow" size={17} /></button>}</div></>}</div>}
    </dialog>
    {running && modal !== 'focus' && <button className="floating-timer" onClick={() => setModal('focus')}><span className="pulsing-dot" /><Icon name="leaf" size={17} />Focus time<span>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span></button>}
  </div>
}

export default App
