// A4 の紙の見本。画面で高さを測って、紙に分ける。印刷では、この紙がそのまま出る

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Block } from './core/parse'
import type { Layout } from './core/layout'
import { paginate, type Measured, type Page } from './core/paginate'

const PAGE_W = 210
const PAGE_H = 297
const MM = 96 / 25.4 // 1mm は何 px か（CSS の決まり）
const PT = 96 / 72 // 1pt は何 px か

export const FONTS: Record<Layout['font'], string> = {
  sans: '"Helvetica Neue", Helvetica, Arial, "Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif',
  serif: 'Georgia, "Times New Roman", "Hiragino Mincho ProN", "Noto Serif JP", "Yu Mincho", serif',
  ud: '"BIZ UDPGothic", "BIZ UDゴシック", Verdana, "Segoe UI", "Hiragino Sans", sans-serif',
}

type Props = {
  blocks: Block[]
  title: string
  layout: Layout
  /** 紙が何枚になったか */
  onPages?: (pages: Page[]) => void
}

export function Sheets({ blocks, title, layout: L, onPages }: Props) {
  const ruler = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const [pages, setPages] = useState<Page[]>([{ items: [], overflow: false }])
  const [gaps, setGaps] = useState<number[]>([])
  const [zoom, setZoom] = useState(1)
  const [fontsReady, setFontsReady] = useState(0)

  const showTitle = L.title && title.trim() !== ''
  // 測るもの: 題名（あれば）と、かたまり
  const items = showTitle ? [null, ...blocks] : blocks

  useEffect(() => {
    let alive = true
    document.fonts?.ready.then(() => alive && setFontsReady((n) => n + 1))
    return () => {
      alive = false
    }
  }, [L.font])

  useLayoutEffect(() => {
    const el = ruler.current
    if (!el) return
    const em = L.fontSize * PT
    const kids = Array.from(el.children) as HTMLElement[]
    const measured: Measured[] = kids.map((k, i) => {
      const it = items[i]
      let gapBefore = L.gap * em
      if (i === 0) gapBefore = 0
      else if (items[i - 1] === null) gapBefore = Math.max(gapBefore, 0.8 * em) // 題名の下
      else if (it && it.speaker) gapBefore += 0.7 * em // 話す人が変わるところは、少し広く
      return { height: k.getBoundingClientRect().height, gapBefore }
    })
    const next = paginate(measured, (PAGE_H - 2 * L.margin) * MM)
    setGaps(measured.map((m) => m.gapBefore))
    setPages(next)
    onPages?.(next)
  }, [blocks, title, L, fontsReady])

  // 見本の大きさを、置き場所の幅に合わせる
  useEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => setZoom(Math.min(1, (el.clientWidth - 24) / (PAGE_W * MM)))
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const text = {
    fontFamily: FONTS[L.font],
    fontSize: `${L.fontSize}pt`,
    lineHeight: L.lineHeight,
  }
  const render = (i: number, key?: number, gap?: number) => {
    const it = items[i]
    const style = gap ? { marginTop: `${gap}px` } : undefined
    if (it === null) return <h1 key={key} className="op-title" style={style}>{title.trim()}</h1>
    return (
      <p key={key} className={L.numbers ? 'op-blk op-has-num' : 'op-blk'} style={style}>
        {L.numbers && <span className="op-num">{it.n}</span>}
        {L.speakerMark && it.speaker && <span className="op-mark">» </span>}
        {it.text}
      </p>
    )
  }

  return (
    <div className="op-preview" ref={box}>
      {/* 測るための、見えない写し */}
      <div className="op-ruler" aria-hidden="true" ref={ruler} style={{ ...text, width: `${PAGE_W - 2 * L.margin}mm` }}>
        {items.map((_, i) => render(i, i))}
      </div>

      <div className="op-sheets" style={{ zoom }}>
        {pages.map((p, pi) => (
          <section key={pi} className="op-sheet" style={{ padding: `${L.margin}mm` }} aria-label={`${pi + 1} 枚目`}>
            <div className="op-body" style={text}>
              {p.items.map((i, k) => render(i, i, k === 0 ? 0 : gaps[i]))}
            </div>
            {p.overflow && <div className="op-over">この紙に入りきらない段落があります。文字を小さくするか、「1 文ずつ」にしてください（この印は印刷されません）</div>}
            {L.pageNumbers && pages.length > 1 && (
              <div className="op-pageno" style={{ bottom: `${Math.max(4, L.margin / 2 - 2)}mm` }}>
                {pi + 1} / {pages.length}
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  )
}
