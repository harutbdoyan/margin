import { useEffect, useMemo, useState } from 'react'

// Notes and explanations with LaTeX in them. KaTeX (src/math-render.ts) loads the first time math is shown; until
// then the text appears as written. compact: display math stays inline, for cards and lists cut to a few lines.
type Render = (text: string, compact?: boolean) => string
let render: Render | null = null
let loading: Promise<Render> | null = null
const load = () => (loading ||= import('./math-render').then(m => (render = m.mathHtml)))
const hasMath = (t: string) => /\$|\\\(|\\\[/.test(t)
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

export function MathText({ text, compact = false, className, as: Tag = 'span' }: { text: string; compact?: boolean; className?: string; as?: 'span' | 'p' | 'h2' | 'h3' }) {
  const [ready, setReady] = useState(!!render)
  useEffect(() => { if (!ready && hasMath(text)) load().then(() => setReady(true), () => {}) }, [ready, text])
  const html = useMemo(() => (ready && render && hasMath(text) ? render(text, compact) : escapeHtml(String(text || ''))), [ready, text, compact])
  return <Tag className={className} dangerouslySetInnerHTML={{ __html: html }} />
}
