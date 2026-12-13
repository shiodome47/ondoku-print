// かたまりを、A4 の紙に分けて並べる。高さは画面で測ったもの（px）をもらう

export type Measured = {
  /** かたまりの高さ */
  height: number
  /** すぐ上のかたまりとの間（紙のいちばん上に来たときは、とる） */
  gapBefore: number
}

export type Page = {
  /** この紙に載せるかたまりの番号（0 から） */
  items: number[]
  /** 1 枚に収まらないかたまりがある（はみ出す） */
  overflow: boolean
}

/** 上から順に詰めて、入らなくなったら次の紙へ */
export function paginate(blocks: Measured[], pageHeight: number): Page[] {
  const pages: Page[] = []
  let cur: Page = { items: [], overflow: false }
  let used = 0
  blocks.forEach((b, i) => {
    const need = cur.items.length ? b.gapBefore + b.height : b.height
    if (cur.items.length && used + need > pageHeight + 0.5) {
      pages.push(cur)
      cur = { items: [], overflow: false }
      used = 0
    }
    used += cur.items.length ? b.gapBefore + b.height : b.height
    cur.items.push(i)
    if (b.height > pageHeight + 0.5) cur.overflow = true
  })
  if (cur.items.length || !pages.length) pages.push(cur)
  return pages
}
