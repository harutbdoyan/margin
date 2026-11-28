// Light or dark: follows the system until you pick one. Stored per browser under "ls.theme"; the study
// workspace frame (public/shim.js) and the sign-in page (public/login.js) read the same key.
export type Theme = 'light' | 'dark'
const KEY = 'ls.theme'

export function savedTheme(): Theme | null {
  try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : null } catch { return null }
}
export const systemTheme = (): Theme => matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
export const currentTheme = (): Theme => savedTheme() || systemTheme()

export function applyTheme(t: Theme | null) {
  if (t) document.documentElement.dataset.theme = t
  else delete document.documentElement.dataset.theme
  // the workspace frame is on this origin: switch it right away (it also hears the storage change)
  for (const f of document.querySelectorAll('iframe')) {
    try { const root = f.contentDocument?.documentElement; if (root) { if (t) root.dataset.theme = t; else delete root.dataset.theme } } catch { /* not loaded */ }
  }
}

export function setTheme(t: Theme) {
  try { localStorage.setItem(KEY, t) } catch { /* private window: this page only */ }
  applyTheme(t)
}
