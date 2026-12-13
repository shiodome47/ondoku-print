// 語彙・チャンクの一覧。本文のどこに出てくるかをさがす。画面なし・計算だけ

export type VocabItem = {
  /** 語・チャンク（例: stop by・let ~ know） */
  term: string
  /** 意味（無くてもよい） */
  meaning: string
}

/** 1 行に 1 つ。「語 = 意味」（タブ・：・: でもよい）。意味は無くてもよい */
export function parseVocab(raw: string): VocabItem[] {
  const out: VocabItem[] = []
  for (const line of raw.replace(/\r\n?/g, '\n').split('\n')) {
    const t = line.trim()
    if (!t) continue
    const m = t.match(/^(.*?)\s*(?:\t|=|＝|：|\s:\s)\s*(.*)$/)
    const term = (m ? m[1] : t).replace(/\s+/g, ' ').trim()
    const meaning = (m ? m[2] : '').trim()
    if (term) out.push({ term, meaning })
  }
  return out
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** 1 語の、形が変わったもの（stops・stopped・making・studied など）も合う書き方 */
function wordPattern(w: string): string {
  if (!/^[A-Za-z]{3,}$/.test(w)) return esc(w)
  const lower = w.toLowerCase()
  if (lower.endsWith('e')) {
    const base = esc(w.slice(0, -1))
    return `${base}(?:e|es|ed|ing|er|ers|est)`
  }
  if (/[^aeiou]y$/i.test(w)) {
    const base = esc(w.slice(0, -1))
    return `${base}(?:y|ies|ied|ying|ier|iest)`
  }
  const last = esc(w.slice(-1))
  return `${esc(w)}(?:s|es|ed|ing|er|ers|est|${last}ed|${last}ing|${last}er)?`
}

const GAP = /^(?:~|〜|～|\.\.\.|…)$/

/** 語・チャンクを、本文の中でさがす書き方にする（合わないものは null） */
export function termRegex(term: string): RegExp | null {
  const tokens = term.split(/\s+/).filter(Boolean)
  if (!tokens.length || tokens.every((t) => GAP.test(t))) return null
  let src = ''
  let gap = false
  for (const t of tokens) {
    if (GAP.test(t)) {
      gap = src !== '' // 頭の ~ は使わない
      continue
    }
    if (src) src += gap ? '\\s+(?:\\S+\\s+){1,4}?' : '\\s+'
    src += wordPattern(t)
    gap = false
  }
  const ascii = tokens.filter((t) => !GAP.test(t)).every((t) => /^[\x21-\x7e]+$/.test(t))
  return new RegExp(ascii ? `(?<![A-Za-z])${src}(?![A-Za-z])` : src, 'gi')
}

export type Hit = { item: number; start: number; end: number }

/** 1 つの文の中で、語彙の出てくるところ（重ならないように。長いものを先に） */
export function findHits(text: string, items: VocabItem[]): Hit[] {
  const all: Hit[] = []
  items.forEach((it, i) => {
    const re = termRegex(it.term)
    if (!re) return
    for (const m of text.matchAll(re)) {
      if (m[0].length) all.push({ item: i, start: m.index!, end: m.index! + m[0].length })
    }
  })
  all.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start)
  const kept: Hit[] = []
  for (const h of all) if (!kept.some((k) => h.start < k.end && k.start < h.end)) kept.push(h)
  return kept.sort((a, b) => a.start - b.start)
}

/** それぞれの語が、はじめて出てくる文の番号（0 から。出てこなければ null） */
export function firstAppearance(texts: string[], items: VocabItem[]): (number | null)[] {
  const first: (number | null)[] = items.map(() => null)
  texts.forEach((t, bi) => {
    for (const h of findHits(t, items)) if (first[h.item] === null) first[h.item] = bi
  })
  return first
}
