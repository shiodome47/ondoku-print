// A4 の紙の見本。画面で高さを測って、紙に分ける。印刷では、この紙がそのまま出る

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Block } from './core/parse'
import type { Layout } from './core/layout'
import { paginate, type Measured, type Page } from './core/paginate'
import { blankLabel } from './core/layout'
import { blankRanges } from './core/blank'
import { findHits, firstAppearance, type VocabItem } from './core/vocab'

const PAGE_W = 210
const PAGE_H = 297
const MM = 96 / 25.4 // 1mm は何 px か（CSS の決まり）
const PT = 96 / 72 // 1pt は何 px か

export const FONTS: Record<Layout['font'], string> = {
  sans: '"Helvetica Neue", Helvetica, Arial, "Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif',
  serif: 'Georgia, "Times New Roman", "Hiragino Mincho ProN", "Noto Serif JP", "Yu Mincho", serif',
  ud: '"BIZ UDPGothic", "BIZ UDゴシック", Verdana, "Segoe UI", "Hiragino Sans", sans-serif',
}

/** 紙に並べるもの */
type Item =
  | { kind: 'title' }
  | { kind: 'block'; b: Block; bi: number }
  | { kind: 'vhead' }
  | { kind: 'ventry'; vi: number }

type Props = {
  blocks: Block[]
  title: string
  vocab: VocabItem[]
  layout: Layout
  /** 紙が何枚になったか */
  onPages?: (pages: Page[]) => void
}

export function Sheets({ blocks, title, vocab, layout: L, onPages }: Props) {
  const ruler = useRef<HTMLDivElement>(null)
  const footRuler = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  // 紙の分け方は、測った items といっしょに持つ。本文が変わった直後（測り直す前）の 1 回は、古い分け方を使わない
  // （使うと、もう無いかたまりの番号をさがして止まる。「＋ 新しく」・全部消す・短いスクリプトに替える、とき）
  const [laid, setLaid] = useState<{ items: Item[] | null; pages: Page[]; gaps: number[] }>({ items: null, pages: [], gaps: [] })
  const [zoom, setZoom] = useState(1)
  const [fontsReady, setFontsReady] = useState(0)

  const useVocab = L.vocabPlace !== 'off' && vocab.length > 0
  const first = useMemo(() => (useVocab ? firstAppearance(blocks.map((b) => b.text), vocab) : []), [blocks, vocab, useVocab])
  // 載せる順: 出てきた順（出てこないものは最後）
  const order = useMemo(() => {
    const idx = vocab.map((_, i) => i)
    return idx.sort((a, b) => (first[a] ?? Infinity) - (first[b] ?? Infinity) || a - b)
  }, [vocab, first])
  // かたまりごとの、そこで初めて出てくる語
  const firstIn = useMemo(() => {
    const m = new Map<number, number[]>()
    for (const vi of order) {
      const bi = first[vi]
      if (bi === null || bi === undefined) continue
      m.set(bi, [...(m.get(bi) ?? []), vi])
    }
    return m
  }, [order, first])

  const labeled = blocks.some((b) => b.label)
  const showTitle = L.title && title.trim() !== ''
  const items: Item[] = useMemo(() => {
    const out: Item[] = []
    if (showTitle) out.push({ kind: 'title' })
    blocks.forEach((b, bi) => out.push({ kind: 'block', b, bi }))
    if (useVocab && L.vocabPlace === 'end') {
      out.push({ kind: 'vhead' })
      for (const vi of order) out.push({ kind: 'ventry', vi })
    }
    return out
  }, [blocks, showTitle, useVocab, L.vocabPlace, order])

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
    const vem = L.vocabSize * PT
    // 紙の下の欄: 1 語ずつの高さと、欄そのものの高さ
    const entryH = new Map<number, number>()
    let footerBase = 0
    const fr = footRuler.current
    if (fr && L.vocabPlace === 'page') {
      const kids = Array.from(fr.children) as HTMLElement[]
      let sum = 0
      kids.forEach((k, i) => {
        const h = k.getBoundingClientRect().height
        entryH.set(order[i], h)
        sum += h
      })
      footerBase = fr.getBoundingClientRect().height - sum + 0.6 * em
    }
    const kids = Array.from(el.children) as HTMLElement[]
    const measured: Measured[] = kids.map((k, i) => {
      const it = items[i]
      const prev = items[i - 1]
      let gapBefore = L.gap * em
      if (i === 0) gapBefore = 0
      else if (prev?.kind === 'title') gapBefore = Math.max(gapBefore, 0.8 * em) // 題名の下
      else if (it.kind === 'block' && it.b.speaker) gapBefore += 0.7 * em // 話す人が変わるところは、少し広く
      // 本文のあとに続けるときは、紙の下の欄と同じくらい詰める（見出しは線だけ）
      else if (it.kind === 'vhead') gapBefore = L.vocabNewPage ? 1.5 * em : 1 * em
      else if (it.kind === 'ventry') gapBefore = prev?.kind === 'vhead' ? (L.vocabNewPage ? 0.5 * vem : 0) : L.vocabNewPage ? 0.25 * vem : 0.16 * vem
      const footer = it.kind === 'block' ? (firstIn.get(it.bi) ?? []).reduce((s, vi) => s + (entryH.get(vi) ?? 0), 0) : 0
      return { height: k.getBoundingClientRect().height, gapBefore, footer, breakBefore: it.kind === 'vhead' && L.vocabNewPage }
    })
    // 「語彙・チャンク」の見出しは、最初の語と同じ紙に（見出しだけが紙の下に残らないように）
    measured.forEach((m, i) => {
      if (items[i].kind === 'vhead' && measured[i + 1]) m.keepNext = measured[i + 1].gapBefore + measured[i + 1].height
    })
    const next = paginate(measured, (PAGE_H - 2 * L.margin) * MM, footerBase)
    setLaid({ items, pages: next, gaps: measured.map((m) => m.gapBefore) })
    onPages?.(next)
  }, [items, title, L, fontsReady, firstIn, order, vocab])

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
  const vtext = { fontFamily: FONTS[L.font], fontSize: `${L.vocabSize}pt` }

  // 本文の 1 文: 語彙に下線・穴埋めの空き（空いた語は、文字を見えなくするだけ。幅はそのまま）
  const marked = (s: string, bi: number): ReactNode => {
    const hits = useVocab && L.underline ? findHits(s, vocab) : []
    const blanks = blankRanges(s, bi, L.blank, L.blankSeed, L.blankHint)
    if (!hits.length && !blanks.length) return s
    const cuts = new Set([0, s.length])
    for (const h of hits) cuts.add(h.start).add(h.end)
    for (const b of blanks) cuts.add(b.start).add(b.start + b.keep).add(b.end)
    const at = [...cuts].sort((a, b) => a - b)
    const out: ReactNode[] = []
    for (let k = 0; k + 1 < at.length; k++) {
      const [a, z] = [at[k], at[k + 1]]
      if (a === z) continue
      const piece = s.slice(a, z)
      const blank = blanks.find((b) => a >= b.start && z <= b.end)
      if (blank) {
        out.push(
          <span key={k} className={a >= blank.start + blank.keep ? (L.blankFaint ? 'op-blank op-faint' : 'op-blank op-hide') : 'op-blank'}>
            {piece}
          </span>,
        )
      } else if (hits.some((h) => a >= h.start && z <= h.end)) {
        out.push(<u key={k} className="op-u">{piece}</u>)
      } else {
        out.push(piece)
      }
    }
    return out
  }

  const entry = (vi: number, key?: number | string) => (
    <div key={key} className="op-v">
      <b>{vocab[vi].term}</b>
      <span>{vocab[vi].meaning}</span>
    </div>
  )

  const render = (i: number, key?: number, gap?: number) => {
    const it = items[i]
    if (!it) return null
    const style = gap ? { marginTop: `${gap}px` } : undefined
    switch (it.kind) {
      case 'title':
        return (
          <h1 key={key} className="op-title" style={style}>
            {title.trim()}
            {L.blank > 0 && <small className="op-title-note">穴埋め {blankLabel(L.blank)}</small>}
          </h1>
        )
      case 'vhead':
        return L.vocabNewPage
          ? <h2 key={key} className="op-vhead" style={{ ...style, ...vtext }}>語彙・チャンク</h2>
          : <div key={key} className="op-vline" style={{ ...style, ...vtext }} />
      case 'ventry':
        return <div key={key} style={{ ...style, ...vtext }}>{entry(it.vi)}</div>
      case 'block': {
        // 行の頭に番号が書いてあれば、それを出す（そのときは自動の番号は付けない）
        const num = labeled ? it.b.label : L.numbers ? String(it.b.n) : undefined
        return (
          <p key={key} className={labeled || L.numbers ? 'op-blk op-has-num' : 'op-blk'} style={style}>
            {num && <span className="op-num">{num}</span>}
            {L.speakerMark && it.b.speaker && <span className="op-mark">» </span>}
            {marked(it.b.text, it.bi)}
          </p>
        )
      }
    }
  }

  const fresh = laid.items === items
  const pages: Page[] = fresh ? laid.pages : [{ items: [], overflow: false }]
  const gaps = laid.gaps

  const footOf = (p: Page) =>
    L.vocabPlace === 'page' && useVocab
      ? p.items.flatMap((i) => {
          const it = items[i]
          return it?.kind === 'block' ? (firstIn.get(it.bi) ?? []) : []
        })
      : []

  return (
    <div className="op-preview" ref={box}>
      {/* 測るための、見えない写し */}
      <div className="op-ruler" aria-hidden="true" ref={ruler} style={{ ...text, width: `${PAGE_W - 2 * L.margin}mm` }}>
        {items.map((_, i) => render(i, i))}
      </div>
      {L.vocabPlace === 'page' && useVocab && (
        <div className="op-ruler" aria-hidden="true" style={{ width: `${PAGE_W - 2 * L.margin}mm` }}>
          <div className="op-foot" ref={footRuler} style={vtext}>
            {order.map((vi) => entry(vi, vi))}
          </div>
        </div>
      )}

      <div className="op-sheets" style={{ zoom }}>
        {pages.map((p, pi) => {
          const foot = footOf(p)
          return (
            <section key={pi} className="op-sheet" style={{ padding: `${L.margin}mm` }} aria-label={`${pi + 1} 枚目`}>
              <div className="op-body" style={text}>
                {p.items.map((i, k) => (
                  <Fragment key={i}>{render(i, undefined, k === 0 ? 0 : gaps[i])}</Fragment>
                ))}
              </div>
              {foot.length > 0 && (
                <div className="op-foot op-foot-page" style={{ ...vtext, left: `${L.margin}mm`, right: `${L.margin}mm`, bottom: `${L.margin}mm` }}>
                  {foot.map((vi) => entry(vi, vi))}
                </div>
              )}
              {p.overflow && <div className="op-over">この紙に入りきらないものがあります。文字を小さくするか、「1 文ずつ」にしてください（この印は印刷されません）</div>}
              {L.pageNumbers && pages.length > 1 && (
                <div className="op-pageno" style={{ bottom: `${Math.max(4, L.margin / 2 - 2)}mm` }}>
                  {pi + 1} / {pages.length}
                </div>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
