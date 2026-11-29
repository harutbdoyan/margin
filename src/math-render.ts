import katex from 'katex'
import 'katex/dist/katex.min.css'

// Loaded on demand by MathText (a separate chunk, so KaTeX doesn't slow down the app's first load).
// Text with LaTeX as the AI writes it: $…$ and \(…\) inline, $$…$$ and \[…\] on their own line. Math is rendered
// with KaTeX (trust off, errors shown in place); everything else is escaped text.
const MATH = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$[^$\n]+?\$)/g
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

export function mathHtml(text: string, compact = false): string {
  return String(text || '').split(MATH).map((part, i) => {
    if (i % 2 === 0) return escapeHtml(part)
    const display = part.startsWith('$$') || part.startsWith('\\[')
    const src = display || part.startsWith('\\(') ? part.slice(2, -2) : part.slice(1, -1)
    try {
      return katex.renderToString(src, { displayMode: display && !compact, throwOnError: false, strict: 'ignore', trust: false, output: 'html' })
    } catch { return escapeHtml(part) }
  }).join('')
}
