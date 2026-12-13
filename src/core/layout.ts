// 紙の見え方の設定

export type FontKind = 'sans' | 'serif' | 'ud'

export type Layout = {
  /** 文字の大きさ（pt） */
  fontSize: number
  /** 行の高さ（文字の大きさの何倍か。大きくすると、行の間に書きこめる） */
  lineHeight: number
  /** 文と文の間（文字の大きさの何倍か） */
  gap: number
  /** 紙のまわりの余白（mm） */
  margin: number
  font: FontKind
  mode: 'line' | 'paragraph'
  split: boolean
  /** 文の番号 */
  numbers: boolean
  /** 話す人が変わるところに » を出す */
  speakerMark: boolean
  /** 1 枚目のいちばん上に題名 */
  title: boolean
  /** 紙の下に「1 / 3」 */
  pageNumbers: boolean
}

export const DEFAULT_LAYOUT: Layout = {
  fontSize: 18,
  lineHeight: 1.8,
  gap: 0.6,
  margin: 15,
  font: 'sans',
  mode: 'line',
  split: false,
  numbers: false,
  speakerMark: true,
  title: true,
  pageNumbers: true,
}

export const LIMITS = {
  fontSize: { min: 9, max: 48, step: 1 },
  lineHeight: { min: 1.1, max: 3.5, step: 0.1 },
  gap: { min: 0, max: 3, step: 0.1 },
  margin: { min: 5, max: 35, step: 1 },
} as const

const clamp = (v: unknown, k: keyof typeof LIMITS, d: number) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return d
  return Math.min(LIMITS[k].max, Math.max(LIMITS[k].min, v))
}

/** 保存してあった設定を読む（形の違うところは、はじめの値に） */
export function readLayout(v: unknown): Layout {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<keyof Layout, unknown>>
  const d = DEFAULT_LAYOUT
  const bool = (x: unknown, def: boolean) => (typeof x === 'boolean' ? x : def)
  return {
    fontSize: clamp(o.fontSize, 'fontSize', d.fontSize),
    lineHeight: clamp(o.lineHeight, 'lineHeight', d.lineHeight),
    gap: clamp(o.gap, 'gap', d.gap),
    margin: clamp(o.margin, 'margin', d.margin),
    font: o.font === 'serif' || o.font === 'ud' ? o.font : 'sans',
    mode: o.mode === 'paragraph' ? 'paragraph' : 'line',
    split: bool(o.split, d.split),
    numbers: bool(o.numbers, d.numbers),
    speakerMark: bool(o.speakerMark, d.speakerMark),
    title: bool(o.title, d.title),
    pageNumbers: bool(o.pageNumbers, d.pageNumbers),
  }
}
