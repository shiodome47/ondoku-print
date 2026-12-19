// かたまりを、A4 の紙に分けて並べる。高さは画面で測ったもの（px）をもらう

export type Measured = {
  /** かたまりの高さ */
  height: number
  /** すぐ上のかたまりとの間（紙のいちばん上に来たときは、とる） */
  gapBefore: number
  /** このかたまりを載せると、紙の下の欄（語彙）がこれだけ増える */
  footer?: number
  /** 新しい紙から始める */
  breakBefore?: boolean
  /** 次のかたまりと同じ紙に載せたい（見出しだけが紙の下に残らないように）。次のかたまりの高さ（間を含む） */
  keepNext?: number
}

export type Page = {
  /** この紙に載せるかたまりの番号（0 から） */
  items: number[]
  /** 1 枚に収まらないかたまりがある（はみ出す） */
  overflow: boolean
}

/**
 * 上から順に詰めて、入らなくなったら次の紙へ。
 * footerBase は、紙の下の欄があるときの、欄そのもの（線・すき間）の高さ
 */
export function paginate(blocks: Measured[], pageHeight: number, footerBase = 0): Page[] {
  const pages: Page[] = []
  let cur: Page = { items: [], overflow: false }
  let used = 0
  let foot = 0
  const footWith = (f: number, add: number) => (f + add > 0 ? footerBase + f + add : 0)
  blocks.forEach((b, i) => {
    const add = b.footer ?? 0
    const need = cur.items.length ? b.gapBefore + b.height : b.height
    const keep = b.keepNext ?? 0
    if (cur.items.length && (b.breakBefore || used + need + keep + footWith(foot, add) > pageHeight + 0.5)) {
      pages.push(cur)
      cur = { items: [], overflow: false }
      used = 0
      foot = 0
    }
    used += cur.items.length ? b.gapBefore + b.height : b.height
    foot += add
    cur.items.push(i)
    if (used + footWith(foot, 0) > pageHeight + 0.5) cur.overflow = true
  })
  if (cur.items.length || !pages.length) pages.push(cur)
  return pages
}
