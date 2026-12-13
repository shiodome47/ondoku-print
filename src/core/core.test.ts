import { describe, expect, it } from 'vitest'
import { readLayout, DEFAULT_LAYOUT } from './layout'
import { paginate } from './paginate'
import { parseScript, splitSentences } from './parse'
import { readSaved, titleOf } from './store'

const LINGQ = `Part four, directions.

You will hear some talks.

» Attention all businesses.

What if you could promote your business?

Well, you can.

» Number 71.

Who is the advertisement intended for?`

describe('parseScript', () => {
  it('1 行ずつ。空の行を飛ばし、» を話す人の変わり目にする', () => {
    const b = parseScript(LINGQ, { mode: 'line', split: false })
    expect(b.map((x) => x.text)).toEqual([
      'Part four, directions.',
      'You will hear some talks.',
      'Attention all businesses.',
      'What if you could promote your business?',
      'Well, you can.',
      'Number 71.',
      'Who is the advertisement intended for?',
    ])
    expect(b.filter((x) => x.speaker).map((x) => x.n)).toEqual([3, 6])
  })

  it('段落にまとめる: » から次の » まで', () => {
    const b = parseScript(LINGQ, { mode: 'paragraph', split: false })
    expect(b.map((x) => x.text)).toEqual([
      'Part four, directions. You will hear some talks.',
      'Attention all businesses. What if you could promote your business? Well, you can.',
      'Number 71. Who is the advertisement intended for?',
    ])
    expect(b.map((x) => x.n)).toEqual([1, 2, 3])
  })

  it('>> や ≫ も印として読む・余分な空白をまとめる', () => {
    const b = parseScript('>>  Hello   there.\n≫ Hi.', { mode: 'line', split: false })
    expect(b).toEqual([
      { text: 'Hello there.', speaker: true, n: 1 },
      { text: 'Hi.', speaker: true, n: 2 },
    ])
  })

  it('文ごとに分ける（話す人の印は最初の文だけ）', () => {
    const b = parseScript('» Good morning. Mr. Lee is here. It costs 3.5 dollars! OK?', { mode: 'line', split: true })
    expect(b.map((x) => x.text)).toEqual(['Good morning.', 'Mr. Lee is here.', 'It costs 3.5 dollars!', 'OK?'])
    expect(b.map((x) => x.speaker)).toEqual([true, false, false, false])
  })
})

describe('splitSentences', () => {
  it('U.S. や e.g. では切らない・引用符のあとで切る', () => {
    expect(splitSentences('He moved to the U.S. last year. She said "Yes." Then left.')).toEqual([
      'He moved to the U.S. last year.',
      'She said "Yes."',
      'Then left.',
    ])
  })
})

describe('paginate', () => {
  it('入らなくなったら次の紙へ。紙のいちばん上では間をとる', () => {
    const p = paginate(
      [
        { height: 40, gapBefore: 10 },
        { height: 40, gapBefore: 10 },
        { height: 40, gapBefore: 10 },
      ],
      95,
    )
    expect(p).toEqual([
      { items: [0, 1], overflow: false },
      { items: [2], overflow: false },
    ])
  })

  it('1 枚に入らないかたまりは、1 枚に 1 つ置いて、はみ出す印', () => {
    const p = paginate([{ height: 10, gapBefore: 0 }, { height: 200, gapBefore: 0 }], 100)
    expect(p).toEqual([
      { items: [0], overflow: false },
      { items: [1], overflow: true },
    ])
  })

  it('何も無くても、白い紙を 1 枚', () => {
    expect(paginate([], 100)).toEqual([{ items: [], overflow: false }])
  })
})

describe('readLayout・readSaved', () => {
  it('はみ出した値はおさめ、知らない値ははじめの値に', () => {
    const l = readLayout({ fontSize: 999, font: 'comic', numbers: 'yes', margin: 20 })
    expect(l.fontSize).toBe(48)
    expect(l.font).toBe('sans')
    expect(l.numbers).toBe(DEFAULT_LAYOUT.numbers)
    expect(l.margin).toBe(20)
  })

  it('こわれたスクリプトは落とし、選んでいたものが無ければ 1 つ目を選ぶ', () => {
    const s = readSaved({ scripts: [{ id: 'a', text: 'x' }, { text: 'no id' }, null], currentId: 'zzz' })
    expect(s.scripts).toEqual([{ id: 'a', title: '', text: 'x', updatedAt: 0 }])
    expect(s.currentId).toBe('a')
  })

  it('題名が無ければ、1 行目から作る', () => {
    expect(titleOf({ id: 'a', title: '', text: '\n» Attention all businesses.\nNext', updatedAt: 0 })).toBe('Attention all businesses.')
    expect(titleOf({ id: 'a', title: '  ', text: '', updatedAt: 0 })).toBe('（題名なし）')
  })
})
