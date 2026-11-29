// Your account's data, read from the server (the same records the study workspace in public/app.js writes).
// Flashcard reviews also write updated SRS schedules back to /api/db/marks/:id; all updates arrive via /api/events.

export type Me = { userId: string; email: string; csrf: string; university: string }

export type StudyRecord = {
  id: string
  kind: string
  title: string
  author?: string
  origin?: string
  elearningId?: string
  courseId?: string
  number?: number | string | null
  pages?: number
  files?: { key: string; role?: string }[]
  progress?: Record<string, number>
  added?: number
  lastOpened?: number
  merged?: { sources?: unknown[] }
}

export type Srs = {
  ease: number
  ivl: number
  reps: number
  lapses: number
  due: number
  last: number
}

export type Mark = {
  id: string
  bookId?: string
  bookTitle?: string
  docKey?: string
  page?: number
  x?: number
  y?: number
  w?: number
  h?: number
  section?: string
  color?: string
  text?: string
  note?: string
  ai?: string
  srs?: Partial<Srs>
  added?: number
  updated?: number
}

export type Slot = { c: string; day: number; s: number; e: number; what: string; room: string; dates?: string[] }
// (a class that isn't weekly and has no dates, e.g. "Every 2 weeks", shows every week with that note in `what`)
export type ScheduleCourse = { name: string; color: string; re?: RegExp }
export type Schedule = { courses: Record<string, ScheduleCourse>; slots: Slot[] }

async function get(url: string): Promise<Response> {
  const r = await fetch(url, { credentials: 'same-origin' })
  if (r.status === 401) { location.replace('/login'); throw new Error('Signed out') }
  return r
}

export async function loadMe(): Promise<Me> {
  const r = await get('/api/me')
  if (!r.ok) throw new Error('Your account couldn’t be loaded. Reload the page.')
  return r.json()
}

export async function loadCollection<T>(col: string): Promise<{ id: string; data: T }[]> {
  const r = await get('/api/db/' + col)
  if (!r.ok) throw new Error('Your ' + col + ' couldn’t be loaded. Reload the page.')
  return r.json()
}

export async function saveMark(mark: Mark, csrf: string): Promise<void> {
  const r = await fetch('/api/db/marks/' + encodeURIComponent(mark.id), {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    body: JSON.stringify(mark),
  })
  if (r.status === 401) { location.replace('/login'); throw new Error('Signed out') }
  if (!r.ok) {
    let msg = 'Couldn’t save your review. Try again.'
    try { const d = await r.json(); if (d && d.message) msg = d.message } catch { /* ignore */ }
    throw new Error(msg)
  }
}

export async function signOut(me: Me | null) {
  // the CSRF token comes with your account; if it hasn't loaded yet, fetch it so the session really ends
  let csrf = me?.csrf || ''
  if (!csrf) { try { csrf = (await (await fetch('/api/me', { credentials: 'same-origin' })).json()).csrf || '' } catch { /* signed out already */ } }
  try { await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrf } }) } catch { /* signed out below anyway */ }
  location.replace('/login')
}

// Calls back with the collection name whenever the study workspace (in any tab) saves something, and with "*"
// after a lost connection comes back (anything may have changed meanwhile). This page holds the tab's only
// connection: it passes every message on to the study workspace frame (public/shim.js listens for it), so a tab
// never uses two of the browser's few connections per site.
export const RELAY = 'ls-change'
const relay = (msg: unknown) => {
  for (const f of document.querySelectorAll('iframe')) { try { f.contentWindow?.postMessage({ type: RELAY, msg }, location.origin) } catch { /* frame not ready */ } }
}
export function watchChanges(onChange: (col: string) => void): { stop: () => void; reconnect: () => void } {
  let es: EventSource | null = null, timer = 0, stopped = false, lost = false
  const listen = () => {
    clearTimeout(timer); timer = 0
    if (es) { es.close(); es = null }
    const cur = new EventSource('/api/events')
    es = cur
    cur.onopen = () => { if (lost) { lost = false; onChange('*'); relay({ col: '*' }) } }
    cur.onmessage = e => {
      let m: { col?: unknown } | null = null
      try { m = JSON.parse(e.data) } catch { return }
      if (m && typeof m.col === 'string') { onChange(m.col); relay(m) }
    }
    cur.onerror = () => {
      if (es !== cur) return
      cur.close(); es = null; lost = true
      if (stopped) return
      // signed out meanwhile (the session ended): go to the sign-in page instead of retrying forever
      fetch('/api/me', { credentials: 'same-origin' }).then(r => { if (r.status === 401) location.replace('/login') }).catch(() => {})
      timer = window.setTimeout(listen, 5000)
    }
  }
  listen()
  return {
    stop: () => { stopped = true; clearTimeout(timer); es?.close(); es = null },
    reconnect: () => { if (!stopped) { lost = false; listen() } },
  }
}

// ---------- Helpers matching the study workspace's own rules ----------
const COURSE_ITEM = new Set(['lecture', 'slides', 'exslides', 'exercise', 'doc'])
export const isCourse = (r: StudyRecord) => r.kind === 'course'
export const isCourseItem = (r: StudyRecord) => COURSE_ITEM.has(r.kind)
export const courseOrigin = (c: StudyRecord) => c.origin || (c.elearningId ? 'uni' : 'own')
// "All lectures": one deck the workspace builds from a course's slides (same test as the workspace)
export const isMerged = (r: StudyRecord) => !!r.merged && Array.isArray(r.merged.sources)

export function mainFileKey(r: StudyRecord): string | undefined {
  const f = (r.files || []).find(x => x.role === 'main') || (r.files || [])[0]
  return f?.key
}

export function pagesRead(r: StudyRecord): number {
  const prog = r.progress || {}
  const mk = mainFileKey(r)
  if (mk !== undefined) {
    const v = prog[mk]
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0
  }
  const vals = Object.values(prog).filter(n => typeof n === 'number' && Number.isFinite(n) && n > 0)
  return vals.length ? Math.max(...vals) : 0
}

export function courseProgress(items: StudyRecord[]): number {
  let read = 0, total = 0
  for (const it of items) {
    if (typeof it.pages !== 'number' || !Number.isFinite(it.pages) || it.pages <= 0) continue
    const seen = pagesRead(it)
    read += Math.min(seen, it.pages); total += it.pages
  }
  return total ? Math.round(read / total * 100) : 0
}

// ---------- Flashcard SRS: exact match to server/edits.js and public/app.js ----------
const DAY = 864e5
export function srsNext(s0: Partial<Srs> | undefined, g: 1 | 2 | 3 | 4, now = Date.now()): Srs {
  const s: Srs = { ease: 2.5, ivl: 0, reps: 0, lapses: 0, due: 0, last: 0, ...(s0 || {}) }
  let ivl: number
  if (g === 1) { s.lapses++; s.reps = 0; s.ease = Math.max(1.3, s.ease - 0.2); ivl = 10 / 1440 }
  else if (g === 2) { s.ease = Math.max(1.3, s.ease - 0.15); ivl = s.reps === 0 ? 0.5 : Math.max(1, s.ivl * 1.2); s.reps++ }
  else if (g === 3) { ivl = s.reps === 0 ? 1 : s.reps === 1 ? 3 : Math.max(s.ivl + 1, s.ivl * s.ease); s.reps++ }
  else { ivl = s.reps === 0 ? 4 : Math.max(s.ivl + 2, s.ivl * s.ease * 1.3); s.ease = Math.min(3.2, s.ease + 0.15); s.reps++ }
  s.ivl = Math.round(ivl * 1000) / 1000
  s.due = now + ivl * DAY
  s.last = now
  return s
}
export function fmtIvl(d: number): string {
  const m = d * 1440
  return m < 60 ? Math.max(1, Math.round(m)) + ' min' : d < 1 ? Math.round(d * 24) + ' h' : d < 30 ? Math.round(d) + ' d' : d < 365 ? Math.round(d / 30) + ' mo' : (d / 365).toFixed(1) + ' y'
}

// A mark without a colour is a Learn mark, as in the workspace
const colorOf = (m: Mark) => m.color || 'yellow'
export const isLearnMark = (m: Mark) => colorOf(m) === 'green' || colorOf(m) === 'yellow'
export const isLearn = (m: Mark) => isLearnMark(m) && !!m.ai
export const isDue = (m: Mark) => !m.srs || (m.srs.due || 0) <= Date.now()
export const markKind = (m: Mark) => m.color === 'blue' ? 'Unclear' : m.color === 'pink' ? 'Exam' : 'Learn'
export const markTone = (m: Mark) => m.color === 'blue' ? 'blue' : m.color === 'pink' ? 'peach' : 'sage'

// Strip markdown punctuation outside math/LaTeX spans so `_` and `>` inside $...$ / $$...$$ stay intact
export function plain(t = ''): string {
  return String(t)
    .split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g)
    .map((part, idx) => {
      if (idx % 2 === 1) return part
      return part
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/(^|\W)_([^_\n]+?)_(?=\W|$)/g, '$1$2')
        .replace(/(^|\n)\s*[#>]+\s*/g, '$1')
        .replace(/[`#]+/g, ' ')
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
}

const str = (v: unknown, n: number) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, n) : '')
const num = (v: unknown, lo: number, hi: number) => { const x = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : v; return typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : null }
const keyOf = (k: unknown) => String(k ?? '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 24)
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const toRe = (v: unknown) => { const s = str(v, 200); if (!s) return null; try { return new RegExp(s, 'i') } catch { return new RegExp(escRe(s), 'i') } }
const nameRe = (name: string) => new RegExp(escRe(name), 'i')
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)
const PALETTE = ['#3474d4', '#17958f', '#c99a06', '#7a5bd1', '#cf4688', '#3f9a3a', '#d9692b', '#6b7686', '#b5523b', '#2f8fb5']

// The timetable as the AI saved it (personal/schedule); same checks as public/personal.js. day: 0 = Sunday.
export function cleanSchedule(d: unknown): Schedule {
  const src = (d && typeof d === 'object' ? d : {}) as { courses?: Record<string, { name?: unknown; color?: unknown; match?: unknown }>; slots?: unknown[] }
  const courses: Record<string, ScheduleCourse> = Object.create(null)
  const out: Schedule = { courses, slots: [] }
  let i = 0
  for (const [k0, c] of Object.entries(src.courses && typeof src.courses === 'object' ? src.courses : {}).slice(0, 40)) {
    const k = keyOf(k0), name = str(c && c.name, 120)
    if (!k || !name || has(out.courses, k)) continue
    const color = typeof c.color === 'string' && /^#[0-9a-f]{6}$/i.test(c.color.trim()) ? c.color.trim() : PALETTE[i++ % PALETTE.length]
    out.courses[k] = { name, color, re: toRe(c.match) || nameRe(name) }
  }
  for (const raw of Array.isArray(src.slots) ? src.slots.slice(0, 120) : []) {
    const sl = (raw || {}) as Record<string, unknown>
    const c = keyOf(sl.c)
    const day = num(sl.day, 0, 6), s = num(sl.s, 0, 24), e = num(sl.e, 0, 24)
    if (!has(out.courses, c) || day == null || s == null || e == null || e <= s) continue
    const dates = Array.isArray(sl.dates) ? sl.dates.filter((x): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x)) : []
    const only = dates.length ? '' : str(sl.only, 60)
    out.slots.push({ c, day: Math.round(day), s, e, what: (str(sl.what, 60) || 'Class') + (only ? ' · ' + only : ''), room: str(sl.room, 80), ...(dates.length ? { dates } : {}) })
  }
  return out
}

export const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const hhmm = (h: number) => { const m = Math.round(h * 60); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }

// ---------- Announcements (collection "schedule"): cancelled, moved, new room, extra sessions, exams ----------
// Same rules as occurrencesOn() in the workspace (legacy/library-studies.html).
export type Change = {
  type?: string; course?: string; day?: number | string | null; start?: number | string | null; end?: number | string | null
  date?: string; from?: string; to?: string; newDate?: string; newDay?: number | string | null; newStart?: number | string | null; newEnd?: number | string | null
  room?: string; what?: string; note?: string
}
export type Occurrence = { slot: Slot; status: '' | 'changed' | 'room' | 'cancelled' | 'moved' | 'extra' | 'exam' | 'movedin'; note: string }
export const changesOf = (announcements: { changes?: unknown }[]): Change[] =>
  announcements.flatMap(a => Array.isArray(a.changes) ? a.changes.filter((c): c is Change => !!c && typeof c === 'object') : [])
export const takesPlace = (o: Occurrence) => o.status !== 'cancelled' && o.status !== 'moved'
export const STATUS_LABEL: Record<string, string> = { cancelled: 'Cancelled', room: 'Room changed', changed: 'Changed', extra: 'Extra session', exam: 'Exam', movedin: 'Moved here', moved: 'Moved' }

export function occurrencesOn(sched: Schedule, ch: Change[], d: Date): Occurrence[] {
  const iso = isoDate(d), out: Occurrence[] = []
  const inRange = (c: Change) => (!c.from || iso >= c.from) && (!c.to || iso <= c.to)
  for (const sl0 of sched.slots) {
    const sl = { ...sl0 }; let status: Occurrence['status'] = '', note = ''
    for (const c of ch.filter(c => c.type === 'slot' && c.course === sl0.c && (c.day == null || +c.day === sl0.day) && (c.start == null || +c.start === sl0.s) && inRange(c))) {
      if (c.newDay != null) sl.day = +c.newDay
      if (c.newStart != null) sl.s = +c.newStart
      if (c.newEnd != null) sl.e = +c.newEnd
      if (c.room) sl.room = c.room
      status = 'changed'; note = c.note || ''
    }
    if (d.getDay() !== sl.day || (sl0.dates && !sl0.dates.includes(iso))) continue
    const hit = (c: Change) => c.course === sl0.c && (c.start == null || +c.start === sl0.s)
    const room = ch.filter(c => c.type === 'room' && hit(c) && (c.date ? c.date === iso : inRange(c))).pop()
    if (room) { sl.room = room.room || sl.room; status = status || 'room'; note = room.note || note }
    const cancel = ch.find(c => c.type === 'cancel' && hit(c) && c.date === iso)
    const moved = ch.find(c => c.type === 'move' && hit(c) && c.date === iso)
    out.push({ slot: sl, status: cancel ? 'cancelled' : moved ? 'moved' : status, note: (cancel || moved)?.note || note })
  }
  for (const c of ch.filter(c => (c.type === 'extra' || c.type === 'exam') && c.date === iso && c.course && has(sched.courses, c.course))) {
    const s = +(c.start ?? 8) || 8
    out.push({ slot: { c: c.course!, day: d.getDay(), s, e: +(c.end ?? 0) || s + 2, what: c.what || (c.type === 'exam' ? 'Exam' : 'Extra session'), room: c.room || '' }, status: c.type as 'extra' | 'exam', note: c.note || '' })
  }
  for (const c of ch.filter(c => c.type === 'move' && (c.newDate || c.date) === iso && c.course && has(sched.courses, c.course))) {
    const base = sched.slots.find(x => x.c === c.course && (c.start == null || x.s === +c.start))
    const s = c.newStart != null ? +c.newStart : base?.s ?? 8
    out.push({ slot: { c: c.course!, day: d.getDay(), s, e: c.newEnd != null ? +c.newEnd : base?.e ?? s + 2, what: base?.what || 'Session', room: c.room || base?.room || '' }, status: 'movedin', note: c.note || '' })
  }
  return out.sort((a, b) => a.slot.s - b.slot.s)
}

// Monday to Sunday of the week that contains `d`
export function weekOf(d: Date): Date[] {
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, i) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i))
}
