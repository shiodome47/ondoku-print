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
  /** 語彙・チャンクを載せるところ。off: 載せない・end: 最後にまとめて・page: 各ページの下（そのページで初めて出たもの） */
  vocabPlace: 'off' | 'end' | 'page'
  /** 語彙の文字の大きさ（pt） */
  vocabSize: number
  /** 本文の、語彙に入れた語に下線 */
  underline: boolean
  /** 最後にまとめるとき、新しい紙から始める */
  vocabNewPage: boolean
  /** 意味を書いていない語は、辞書の意味を載せる */
  autoMeaning: boolean
  /** 穴埋め: 語を空ける割合（0〜100。0 は空けない） */
  blank: number
  /** 穴埋め: 空けた語の、頭の 1 文字を残す */
  blankHint: boolean
  /** 穴埋め: 空けるところの並び（変えると入れ替わる） */
  blankSeed: number
  /** 穴埋め: 空けた語を、見えなくせずに、うすい色で出す */
  blankFaint: boolean
}

/** 穴埋めのボタン（空ける割合） */
export const BLANK_LEVELS = [0, 30, 50, 70, 90, 100] as const

export function blankLabel(level: number): string {
  if (level <= 0) return 'なし'
  if (level >= 100) return '全部'
  return `${Math.round(level / 10)} 割`
}

export const DEFAULT_LAYOUT: Layout = {
  fontSize: 18,
  lineHeight: 1.8,
  gap: 0.6,
  margin: 15,
  font: 'sans',
  mode: 'line',
  split: true,
  numbers: false,
  speakerMark: true,
  title: true,
  pageNumbers: true,
  vocabPlace: 'end',
  vocabSize: 11,
  underline: true,
  vocabNewPage: false,
  autoMeaning: true,
  blank: 0,
  blankHint: false,
  blankSeed: 1,
  blankFaint: false,
}

export const LIMITS = {
  fontSize: { min: 9, max: 48, step: 1 },
  lineHeight: { min: 1.1, max: 3.5, step: 0.1 },
  gap: { min: 0, max: 3, step: 0.1 },
  margin: { min: 5, max: 35, step: 1 },
  vocabSize: { min: 7, max: 28, step: 1 },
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
    vocabPlace: o.vocabPlace === 'off' || o.vocabPlace === 'page' ? o.vocabPlace : 'end',
    vocabSize: clamp(o.vocabSize, 'vocabSize', d.vocabSize),
    underline: bool(o.underline, d.underline),
    vocabNewPage: bool(o.vocabNewPage, d.vocabNewPage),
    autoMeaning: bool(o.autoMeaning, d.autoMeaning),
    blank: typeof o.blank === 'number' && Number.isFinite(o.blank) ? Math.min(100, Math.max(0, Math.round(o.blank))) : d.blank,
    blankHint: bool(o.blankHint, d.blankHint),
    blankFaint: bool(o.blankFaint, d.blankFaint),
    blankSeed: typeof o.blankSeed === 'number' && Number.isInteger(o.blankSeed) ? o.blankSeed : d.blankSeed,
  }
}
