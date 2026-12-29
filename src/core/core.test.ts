import { describe, expect, it } from 'vitest'
import { readLayout, DEFAULT_LAYOUT } from './layout'
import { blankRanges, countWords } from './blank'
import { paginate } from './paginate'
import { parseScript, splitSentences } from './parse'
import { fillUrls, keepUrls, merge, readPayload, readSaved, removeScript, titleOf, toPayload, type Deleted, type Saved, type Script } from './store'
import { folderNames, groupScripts, moveToFolder, removeScripts, renameFolder, shortTitle, sourceLink } from './library'
import { findHits, firstAppearance, parseVocab, termRegex } from './vocab'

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

describe('行の頭の番号', () => {
  it('「12. 」を番号として取り出し、文ごとに分けない', () => {
    const b = parseScript('12. Hello there. How are you?\n13) "Hi." / "Hey."\nNo number. Two sentences.', { mode: 'line', split: true })
    expect(b.map((x) => [x.label, x.text])).toEqual([
      ['12', 'Hello there. How are you?'],
      ['13', '"Hi." / "Hey."'],
      [undefined, 'No number.'],
      [undefined, 'Two sentences.'],
    ])
  })
  it('» のあとの番号も読む。数だけの行や、年（1965 was）は番号にしない', () => {
    const b = parseScript('» 7. Good morning.\n42.\n1965 was a good year.\n12.5 percent rose.', { mode: 'line', split: false })
    expect(b.map((x) => [x.label, x.speaker, x.text])).toEqual([
      ['7', true, 'Good morning.'],
      [undefined, false, '42.'],
      [undefined, false, '1965 was a good year.'],
      [undefined, false, '12.5 percent rose.'],
    ])
  })
  it('段落にまとめるときも、番号の行で区切る', () => {
    const b = parseScript('1. One.\nmore\n2. Two.', { mode: 'paragraph', split: false })
    expect(b.map((x) => [x.label, x.text])).toEqual([['1', 'One. more'], ['2', 'Two.']])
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
    // はじめは、語彙を本文のあとに続けて載せる（本文の間に挟まない）
    expect(DEFAULT_LAYOUT.vocabPlace).toBe('end')
    expect(DEFAULT_LAYOUT.vocabNewPage).toBe(false)
    expect(readLayout({ vocabPlace: 'page' }).vocabPlace).toBe('page')
    expect(readLayout({ vocabPlace: 'xx' }).vocabPlace).toBe('end')
    expect(l.margin).toBe(20)
  })

  it('こわれたスクリプトは落とし、選んでいたものが無ければ 1 つ目を選ぶ', () => {
    const s = readSaved({ scripts: [{ id: 'a', text: 'x' }, { text: 'no id' }, null], currentId: 'zzz' })
    expect(s.scripts).toEqual([{ id: 'a', title: '', text: 'x', vocab: '', folder: '', updatedAt: 0 }])
    expect(s.currentId).toBe('a')
  })

  it('見え方を一度も変えていなければ、いまのはじめの値。変えていれば、そのまま', () => {
    expect(readSaved({ scripts: [], layout: { ...DEFAULT_LAYOUT, split: false }, layoutAt: 0 }).layout).toEqual(DEFAULT_LAYOUT)
    expect(readSaved({ scripts: [], layout: { ...DEFAULT_LAYOUT, split: false }, layoutAt: 5 }).layout.split).toBe(false)
  })

  it('題名が無ければ、1 行目から作る', () => {
    expect(titleOf({ id: 'a', title: '', text: '\n» Attention all businesses.\nNext', vocab: '', folder: '', updatedAt: 0 })).toBe('Attention all businesses.')
    expect(titleOf({ id: 'a', title: '  ', text: '', vocab: '', folder: '', updatedAt: 0 })).toBe('（題名なし）')
  })
})


describe('parseVocab', () => {
  it('「語 = 意味」・タブ・：・意味なし', () => {
    expect(parseVocab('stop by = 立ち寄る\nheighten\t高める\n\nvisibility：目立つこと\n  durable  \nallow ~ to : ～が…できるようにする')).toEqual([
      { term: 'stop by', meaning: '立ち寄る' },
      { term: 'heighten', meaning: '高める' },
      { term: 'visibility', meaning: '目立つこと' },
      { term: 'durable', meaning: '' },
      { term: 'allow ~ to', meaning: '～が…できるようにする' },
    ])
  })
})

describe('termRegex・findHits', () => {
  const hit = (term: string, text: string) => text.match(termRegex(term)!)?.[0] ?? null
  it('形が変わったものも合う', () => {
    expect(hit('stop by', 'She stopped by the office.')).toBe('stopped by')
    expect(hit('stop by', 'He is stopping by later.')).toBe('stopping by')
    expect(hit('make', 'They are making a plan.')).toBe('making')
    expect(hit('study', 'He studied hard.')).toBe('studied')
    expect(hit('promote', 'It promotes your business.')).toBe('promotes')
    expect(hit('Heighten', 'We will heighten it.')).toBe('heighten')
  })
  it('ほかの語の一部には合わない', () => {
    expect(hit('car', 'The cart is here.')).toBeNull()
    expect(hit('wrap', 'car wraps')).toBe('wraps')
    expect(hit('stop', 'nonstop')).toBeNull()
  })
  it('~ は間に入る語', () => {
    expect(hit('let ~ know', 'Please let me know soon.')).toBe('let me know')
    expect(hit('allow ~ to', 'This allows the team to grow.')).toBe('allows the team to')
    expect(hit('let ~ know', 'let know')).toBeNull()
  })
  it('重なるときは、長いほうを使う', () => {
    const items = parseVocab('car\ncar wrap\nwrap')
    const h = findHits('Our car wraps are large. A car.', items)
    expect(h.map((x) => [items[x.item].term, x.start, x.end])).toEqual([
      ['car wrap', 4, 13],
      ['car', 27, 30],
    ])
  })
  it('はじめて出てくる文の番号', () => {
    const items = parseVocab('wrap\ndurable\nnothing')
    expect(firstAppearance(['Hello.', 'Car wraps.', 'Durable wraps.'], items)).toEqual([1, 2, null])
  })
})

describe('paginate（紙の下の欄）', () => {
  it('欄の高さも入れて、入らなければ次の紙へ', () => {
    const p = paginate(
      [
        { height: 40, gapBefore: 0 },
        { height: 40, gapBefore: 0, footer: 10 },
        { height: 10, gapBefore: 0 },
      ],
      100,
      5,
    )
    // 40 + 40 + 欄(5+10) = 95。次の 10 は入らない
    expect(p.map((x) => x.items)).toEqual([[0, 1], [2]])
  })
  it('見出しは次のかたまりと同じ紙に', () => {
    // 見出し（10）は 80 の下に入るが、次の 20 と並べると入らない → 見出しから次の紙へ
    const p = paginate([{ height: 80, gapBefore: 0 }, { height: 10, gapBefore: 0, keepNext: 20 }, { height: 20, gapBefore: 0 }], 100)
    expect(p.map((x) => x.items)).toEqual([[0], [1, 2]])
  })
  it('新しい紙から始める', () => {
    const p = paginate([{ height: 10, gapBefore: 0 }, { height: 10, gapBefore: 0, breakBefore: true }], 100)
    expect(p.map((x) => x.items)).toEqual([[0], [1]])
  })
})

describe('merge・removeScript・payload', () => {
  const sc = (id: string, at: number, text = id): Script => ({ id, title: '', text, vocab: '', folder: '', updatedAt: at })
  const base = (scripts: Script[], deleted: Deleted[] = [], layoutAt = 0): Saved => ({ scripts, deleted, currentId: scripts[0]?.id ?? null, layout: DEFAULT_LAYOUT, layoutAt })

  it('片方にしか無いものは残し、同じものは新しいほう', () => {
    const m = merge(base([sc('a', 1), sc('b', 5, 'b-old')]), base([sc('b', 9, 'b-new'), sc('c', 2)]))
    expect(m.scripts.map((s) => [s.id, s.text]).sort()).toEqual([['a', 'a'], ['b', 'b-new'], ['c', 'c']])
  })

  it('消した印が新しければ消え、消したあとで直したものは残る', () => {
    const local = removeScript(base([sc('a', 1), sc('b', 1)]), 'a', 10)
    expect(local.scripts.map((s) => s.id)).toEqual(['b'])
    expect(merge(local, base([sc('a', 5), sc('b', 1)])).scripts.map((s) => s.id)).toEqual(['b'])
    const m = merge(local, base([sc('a', 20)]))
    expect(m.scripts.map((s) => s.id).sort()).toEqual(['a', 'b'])
    expect(m.deleted).toEqual([])
  })

  it('紙の見え方は、あとで変えたほう', () => {
    const other = { ...base([], [], 9), layout: { ...DEFAULT_LAYOUT, fontSize: 30 } }
    expect(merge(base([], [], 3), other).layout.fontSize).toBe(30)
    expect(merge({ ...other, layoutAt: 20 }, base([], [], 3)).layout.fontSize).toBe(30)
  })

  it('書き出した形を読む。ほかのアプリのファイルは読まない', () => {
    const p = toPayload(base([sc('a', 1)], [{ id: 'z', at: 3 }]))
    expect(readPayload(JSON.parse(JSON.stringify(p)))).toEqual(p)
    expect(readPayload({ app: 'dandori', scripts: [] })).toBeNull()
  })
})

describe('穴埋め', () => {
  const T = "Raptech Innovations will heighten your business's visibility with our car wraps at 9:00."
  const words = (r: { start: number; end: number }[]) => r.map((b) => T.slice(b.start, b.end))

  it('0 は空けない・全部は全部の語', () => {
    expect(blankRanges(T, 0, 0, 1, false)).toEqual([])
    expect(words(blankRanges(T, 0, 100, 1, false))).toEqual(["Raptech", "Innovations", "will", "heighten", "your", "business's", "visibility", "with", "our", "car", "wraps", "at", "9:00"])
    expect(countWords(T)).toBe(13)
  })

  it('割合を上げても、前に空けた語は空いたまま。いつも同じところが空く', () => {
    const a = words(blankRanges(T, 3, 30, 7, false))
    const b = words(blankRanges(T, 3, 70, 7, false))
    expect(a.every((w) => b.includes(w))).toBe(true)
    expect(b.length).toBeGreaterThanOrEqual(a.length)
    expect(blankRanges(T, 3, 50, 7, false)).toEqual(blankRanges(T, 3, 50, 7, false))
  })

  it('並びを変えると、空くところが変わる。だいたい割合のとおり', () => {
    const long = Array.from({ length: 400 }, (_, i) => `w${i}`).join(' ')
    const n = blankRanges(long, 0, 50, 1, false).length
    expect(n).toBeGreaterThan(150)
    expect(n).toBeLessThan(250)
    expect(blankRanges(long, 0, 50, 2, false)).not.toEqual(blankRanges(long, 0, 50, 1, false))
  })

  it('頭の文字を残す（1 文字の語は残さない）', () => {
    const r = blankRanges('I can go.', 0, 100, 1, true)
    expect(r.map((b) => b.keep)).toEqual([0, 1, 1])
  })

  it('保存した設定を読む', () => {
    expect(readLayout({ blank: 250, blankHint: true, blankSeed: 4, blankFaint: true })).toMatchObject({ blank: 100, blankHint: true, blankSeed: 4, blankFaint: true })
    expect(readLayout({ blank: 'x', blankSeed: 1.5 })).toMatchObject({ blank: 0, blankHint: false, blankSeed: 1, blankFaint: false })
  })
})

describe('一覧（フォルダ）', () => {
  const S = (id: string, title: string, folder = '', updatedAt = 0, text = ''): Script => ({ id, title, text, vocab: '', folder, updatedAt })
  const all = [
    S('a', 'ALL IN ONE 51–100', 'ALL IN ONE', 5),
    S('b', 'ALL IN ONE 1–50', 'ALL IN ONE', 1),
    S('c', 'TOEIC P4 Q74–76 話', 'TOEIC P4', 2, 'Good morning everyone'),
    S('d', 'TOEIC P4 Q71–73 広告', 'TOEIC P4', 3),
    S('e', 'ためしの文', '', 9),
  ]

  it('フォルダごと・数の順にまとめる。フォルダなしは最後', () => {
    const g = groupScripts(all)
    expect(g.map((f) => [f.name, f.scripts.map((s) => s.id)])).toEqual([
      ['ALL IN ONE', ['b', 'a']],
      ['TOEIC P4', ['d', 'c']],
      ['', ['e']],
    ])
    expect(groupScripts(all, '', 'recent')[0].scripts.map((s) => s.id)).toEqual(['a', 'b'])
  })

  it('一覧の題名は、フォルダの名前を省く', () => {
    expect(shortTitle(all[3])).toBe('Q71–73 広告')
    expect(shortTitle(S('x', 'ALL IN ONE', 'ALL IN ONE'))).toBe('ALL IN ONE')
    expect(shortTitle(S('x', 'Other', 'ALL IN ONE'))).toBe('Other')
  })

  it('さがす: 題名・フォルダ・本文。言葉は全部合うものだけ', () => {
    expect(groupScripts(all, 'good morning').flatMap((f) => f.scripts.map((s) => s.id))).toEqual(['c'])
    expect(groupScripts(all, 'all 51').flatMap((f) => f.scripts.map((s) => s.id))).toEqual(['a'])
    expect(folderNames(all)).toEqual(['ALL IN ONE', 'TOEIC P4'])
  })

  it('まとめて移す・名前を変える・消す', () => {
    const saved: Saved = { scripts: all, deleted: [], currentId: 'e', layout: DEFAULT_LAYOUT, layoutAt: 0 }
    const moved = moveToFolder(saved, ['e', 'b'], '  練習  ', 100)
    expect(moved.scripts.filter((s) => s.folder === '練習').map((s) => [s.id, s.updatedAt])).toEqual([['b', 100], ['e', 100]])
    const renamed = renameFolder(saved, 'TOEIC P4', 'Part 4', 200)
    expect(renamed.scripts.filter((s) => s.folder === 'Part 4').map((s) => s.id)).toEqual(['c', 'd'])
    const gone = removeScripts(saved, ['a', 'e'], 300)
    expect(gone.scripts.map((s) => s.id)).toEqual(['b', 'c', 'd'])
    expect(gone.deleted.map((d) => d.id)).toEqual(['a', 'e'])
    expect(gone.currentId).toBe('b')
  })

  it('フォルダを読む（無ければ空）', () => {
    const s = readSaved({ scripts: [{ id: 'a', text: 'x', folder: '  A   B ' }, { id: 'b', text: 'y' }] })
    expect(s.scripts.map((x) => x.folder)).toEqual(['A B', ''])
  })
})

describe('元の動画・ページのリンク', () => {
  it('http(s) だけ。www. や youtu.be は https を付ける', () => {
    expect(sourceLink('https://www.youtube.com/watch?v=Unzc731iCUY')).toEqual({ href: 'https://www.youtube.com/watch?v=Unzc731iCUY', site: 'YouTube', youtube: true })
    expect(sourceLink('youtu.be/Unzc731iCUY')?.href).toBe('https://youtu.be/Unzc731iCUY')
    expect(sourceLink('www.example.com/a')).toEqual({ href: 'https://www.example.com/a', site: 'example.com', youtube: false })
    expect(sourceLink('javascript:alert(1)')).toBeNull()
    expect(sourceLink('')).toBeNull()
    expect(sourceLink(undefined)).toBeNull()
  })
  it('同じ時刻なら URL のあるほうを残す（古い画面が URL を落としても戻る）', () => {
    const base = (scripts: Script[]): Saved => ({ scripts, deleted: [], currentId: null, layout: DEFAULT_LAYOUT, layoutAt: 0 })
    const withUrl: Script = { id: 'a', title: '', text: 'x', vocab: '', folder: '', url: 'https://youtu.be/x', updatedAt: 5 }
    const noUrl: Script = { id: 'a', title: '', text: 'x', vocab: '', folder: '', updatedAt: 5 }
    expect(merge(base([noUrl]), base([withUrl])).scripts[0].url).toBe('https://youtu.be/x')
    expect(merge(base([withUrl]), base([noUrl])).scripts[0].url).toBe('https://youtu.be/x')
    // 新しく直したほうは、URL が無くてもそちら
    expect(merge(base([withUrl]), base([{ ...noUrl, updatedAt: 6 }])).scripts[0].url).toBeUndefined()
  })
  it('この版が知らない欄も残す（古い版が新しい欄を消さない）', () => {
    const s = readSaved({ scripts: [{ id: 'a', text: 'x', future: { n: 1 } }] }).scripts
    expect((s[0] as Record<string, unknown>).future).toEqual({ n: 1 })
    expect(readSaved(JSON.parse(JSON.stringify({ scripts: s }))).scripts[0]).toEqual(s[0])
  })
  it('ファイルの URL を、手元の新しいほうにも付ける（本文が同じときだけ）', () => {
    const mk = (scripts: Script[]): Saved => ({ scripts, deleted: [], currentId: null, layout: DEFAULT_LAYOUT, layoutAt: 0 })
    const local: Script = { id: 'a', title: '', text: 'x', vocab: '', folder: 'F', updatedAt: 9 }
    const file: Script = { id: 'a', title: '', text: 'x', vocab: '', folder: '', url: 'https://youtu.be/x', updatedAt: 5 }
    const out = fillUrls(merge(mk([local]), mk([file])), [file], 100).scripts[0]
    expect(out).toMatchObject({ url: 'https://youtu.be/x', folder: 'F', updatedAt: 100 })
    const edited = fillUrls(merge(mk([{ ...local, text: 'y' }]), mk([file])), [file], 100).scripts[0]
    expect(edited.url).toBeUndefined()
  })
  it('同期先に URL が無くても、手元の URL を残す（同期先が新しいときは、同期先のまま）', () => {
    const l: Script = { id: 'a', title: '', text: 'x', vocab: '', folder: '', url: 'https://youtu.be/x', updatedAt: 5 }
    const r: Script = { id: 'a', title: '', text: 'x', vocab: 'v', folder: '', updatedAt: 5 }
    expect(keepUrls([l], [r])).toEqual({ scripts: [{ ...r, url: 'https://youtu.be/x' }], changed: true })
    expect(keepUrls([l], [{ ...r, updatedAt: 6 }])).toEqual({ scripts: [{ ...r, updatedAt: 6 }], changed: false })
    expect(keepUrls([l], [{ ...r, url: 'https://example.com/' }]).changed).toBe(false)
    expect(keepUrls([], [r]).changed).toBe(false)
  })
  it('読みこみで URL を残す（無いものは付けない）', () => {
    const s = readSaved({ scripts: [{ id: 'a', text: 'x', url: ' https://youtu.be/x ' }, { id: 'b', text: 'y' }] }).scripts
    expect(s[0].url).toBe('https://youtu.be/x')
    expect('url' in s[1]).toBe(false)
  })
})
