// 穴埋め: 文の中の語を、決まった割合で空ける。画面なし・計算だけ
// - 同じ「並び」なら、割合を上げても、前に空けた語はそのまま空いている（3 割 → 5 割で、空きが足されるだけ）
// - 空けた語の幅は、もとの語と同じ（文字を見えなくするだけ）。だから紙の分け方は変わらない

/** 空けるところ。start から keep 文字は見せる（頭の文字のヒント） */
export type BlankRange = { start: number; end: number; keep: number }

/** 空けるもの: 英語の語・数（don't・300-page・9:00 などは 1 つ） */
const WORD = /[\p{L}\p{N}]+(?:['’\-:.,][\p{L}\p{N}]+)*/gu

/** 0 以上 1 未満の、決まった数（同じ文字からは、いつも同じ数） */
export function rank(key: string): number {
  // FNV-1a で数にしてから、よく混ぜる
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 2 ** 32
}

/**
 * 1 つの文の、空けるところ。
 * @param where その文の場所（何番目の文か）。同じ語でも、場所が違えば空くかどうかが変わる
 * @param level 空ける割合（0〜100）
 * @param seed 並び。変えると、空くところが入れ替わる
 * @param hint 頭の 1 文字を残す（2 文字以上の語だけ）
 */
export function blankRanges(text: string, where: number, level: number, seed: number, hint: boolean): BlankRange[] {
  if (level <= 0) return []
  const out: BlankRange[] = []
  let wi = 0
  for (const m of text.matchAll(WORD)) {
    const r = rank(`${seed}:${where}:${wi++}`)
    if (level >= 100 || r * 100 < level) {
      const start = m.index!
      out.push({ start, end: start + m[0].length, keep: hint && m[0].length >= 2 ? 1 : 0 })
    }
  }
  return out
}

/** 文の中の語の数（空いた数を出すため） */
export function countWords(text: string): number {
  return [...text.matchAll(WORD)].length
}
