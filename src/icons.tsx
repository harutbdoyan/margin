import type { ReactNode } from 'react'

export type IconName = 'grid' | 'book' | 'calendar' | 'note' | 'cards' | 'folder' | 'search' | 'bell' | 'chevron' | 'arrow' | 'plus' | 'clock' | 'check' | 'sun' | 'moon' | 'monitor' | 'close' | 'play' | 'pause' | 'spark' | 'help' | 'settings' | 'logout' | 'target' | 'trend' | 'menu' | 'external' | 'leaf'

export function Icon({ name, size = 20, ...props }: { name: IconName; size?: number; className?: string }) {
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
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
    monitor: <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8m-4-4v4" /></>,
    moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />,
    leaf: <><path d="M20 3C9 2 3 7 5 14s15 8 15-11ZM5 21 16 9" /></>,
  }
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths[name]}</svg>
}

export function CourseArt({ tone = 'blue', label = '' }: { tone?: string; label?: string }) {
  return <div className={`course-art ${tone}`} aria-hidden="true">
    <span className="art-grid" />
    {tone === 'blue' ? <div className="orbit-art"><i /><i /><i /><span /></div>
      : tone === 'peach' ? <div className="shape-art"><i /><i /><i /></div>
      : tone === 'sage' ? <div className="arch-art"><i /><i /><i /><i /></div>
      : <div className="research-art"><i /><i /><i /></div>}
    {label && <span className="art-index">{label}</span>}
  </div>
}
