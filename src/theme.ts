// Light, dark, or the system's setting (the default). Stored per browser under "ls.theme" ("light" or "dark";
// nothing saved means follow the system). The study workspace frame (public/shim.js) and the sign-in page
// (public/login.js) read the same key.
export type Theme = 'light' | 'dark'
export type ThemeChoice = Theme | 'system'
const KEY = 'ls.theme'

export function savedTheme(): Theme | null {
  try { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : null } catch { return null }
}
export const savedChoice = (): ThemeChoice => savedTheme() || 'system'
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

export function setThemeChoice(c: ThemeChoice) {
  try { if (c === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, c) } catch { /* private window: this page only */ }
  applyTheme(c === 'system' ? null : c)
}
