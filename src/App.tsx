import { useEffect, useMemo, useRef, useState } from 'react'
import { DEFAULT_LAYOUT, LIMITS, type Layout } from './core/layout'
import { parseScript } from './core/parse'
import type { Page } from './core/paginate'
import { readSaved, titleOf, type Saved, type Script } from './core/store'
import { Sheets } from './Sheets'
import { firstAppearance, parseVocab } from './core/vocab'

const KEY = 'ondoku-print:v1'

const SAMPLE_VOCAB = `community garden = 地域の菜園
plant = 植える
take a pair of ~ = ～を 1 組とる
move ~ outside = ～を外に出す`

const SAMPLE = `» Good morning, everyone, and welcome to the community garden.
Today we are going to plant tomatoes and beans.
Please take a pair of gloves from the box by the gate.
» Excuse me, where should we put the seeds?
» Put them in the small pots on the long table.
We will move them outside next week, when the weather is warmer.`

function load(): Saved {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return readSaved(JSON.parse(raw))
  } catch {
    // 読めなければ、はじめから
  }
  const first: Script = { id: newId(), title: 'ためしの文', text: SAMPLE, vocab: SAMPLE_VOCAB, updatedAt: Date.now() }
  return { scripts: [first], currentId: first.id, layout: DEFAULT_LAYOUT }
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

export function App() {
  const [saved, setSaved] = useState<Saved>(load)
  const [pages, setPages] = useState<Page[]>([])
  const { scripts, layout: L } = saved
  const cur = scripts.find((s) => s.id === saved.currentId) ?? null

  // 少し待ってから残す（打つたびに書かない）
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(saved))
      } catch {
        // いっぱいなどで残せないときは、あきらめる（画面はそのまま使える）
      }
    }, 300)
    return () => clearTimeout(t)
  }, [saved])

  const blocks = useMemo(() => parseScript(cur?.text ?? '', { mode: L.mode, split: L.split }), [cur?.text, L.mode, L.split])
  const vocab = useMemo(() => parseVocab(cur?.vocab ?? ''), [cur?.vocab])
  const missing = useMemo(() => {
    const f = firstAppearance(blocks.map((b) => b.text), vocab)
    return vocab.filter((_, i) => f[i] === null).map((v) => v.term)
  }, [blocks, vocab])
  const scriptBox = useRef<HTMLTextAreaElement>(null)
  // 本文で選んだところを、語彙の欄の最後に足す
  const addSelection = () => {
    const el = scriptBox.current
    if (!el || !cur) return
    const sel = el.value.slice(el.selectionStart, el.selectionEnd).replace(/^(?:»|≫|>>)\s*/, '').replace(/\s+/g, ' ').trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    if (!sel) {
      alert('先に、スクリプトの欄で語やチャンクを選んでください（ドラッグで選ぶ）')
      return
    }
    const v = cur.vocab.replace(/\s+$/, '')
    setScript({ vocab: (v ? v + '\n' : '') + sel + ' = ' })
  }

  const setLayout = (patch: Partial<Layout>) => setSaved((s) => ({ ...s, layout: { ...s.layout, ...patch } }))
  const setScript = (patch: Partial<Script>) =>
    setSaved((s) => ({ ...s, scripts: s.scripts.map((x) => (x.id === s.currentId ? { ...x, ...patch, updatedAt: Date.now() } : x)) }))
  const addScript = () => {
    const s: Script = { id: newId(), title: '', text: '', vocab: '', updatedAt: Date.now() }
    setSaved((v) => ({ ...v, scripts: [s, ...v.scripts], currentId: s.id }))
  }
  const removeScript = () => {
    if (!cur) return
    if (!confirm(`「${titleOf(cur)}」を消しますか？（もとに戻せません）`)) return
    setSaved((v) => {
      const rest = v.scripts.filter((x) => x.id !== cur.id)
      return { ...v, scripts: rest, currentId: rest[0]?.id ?? null }
    })
  }

  const sorted = [...scripts].sort((a, b) => b.updatedAt - a.updatedAt)
  const overflow = pages.some((p) => p.overflow)

  return (
    <div className="op-app">
      <aside className="op-panel">
        <header className="op-head">
          <h1>音読プリント</h1>
          <p>音読用のスクリプトを、好きな文字の大きさで A4 に印刷します。</p>
        </header>

        <section className="op-group">
          <div className="op-row">
            <select
              aria-label="スクリプトを選ぶ"
              value={cur?.id ?? ''}
              onChange={(e) => setSaved((s) => ({ ...s, currentId: e.target.value }))}
              disabled={!scripts.length}
            >
              {!scripts.length && <option value="">（まだありません）</option>}
              {sorted.map((s) => (
                <option key={s.id} value={s.id}>
                  {titleOf(s)}
                </option>
              ))}
            </select>
            <button type="button" onClick={addScript}>＋ 新しく</button>
            <button type="button" className="op-danger" onClick={removeScript} disabled={!cur}>消す</button>
          </div>

          {cur ? (
            <>
              <label className="op-field">
                <span>題名</span>
                <input value={cur.title} placeholder="例: TOEIC 公式問題集 13 Test 1 Part 4" onChange={(e) => setScript({ title: e.target.value })} />
              </label>
              <label className="op-field">
                <span>スクリプト（LingQ などからコピーして、そのまま貼る。行の頭の » は、話す人が変わる印）</span>
                <textarea ref={scriptBox} value={cur.text} rows={12} spellCheck={false} onChange={(e) => setScript({ text: e.target.value })} placeholder="ここに英文を貼る" />
              </label>
              <div className="op-field">
                <span className="op-field-head">
                  語彙・チャンク
                  <button type="button" onClick={addSelection}>本文で選んだところを足す</button>
                </span>
                <textarea
                  aria-label="語彙・チャンク"
                  value={cur.vocab}
                  rows={6}
                  spellCheck={false}
                  onChange={(e) => setScript({ vocab: e.target.value })}
                  placeholder={'1 行に 1 つ。例:\nstop by = 立ち寄る\nheighten = 高める\nlet ~ know = ～に知らせる'}
                />
                <small className="op-muted">
                  「語 = 意味」（タブ・：でもよい。意味は無くてもよい）。形が変わったもの（stopped・stopping）も見つける。<code>~</code> は間に入る語（let ~ know → let me know）。
                </small>
                {vocab.length > 0 && (
                  <small className={missing.length ? 'op-warn-text' : 'op-muted'}>
                    本文で見つかった: {vocab.length - missing.length} / {vocab.length}
                    {missing.length > 0 && `（見つからない: ${missing.join('・')}。最後にまとめるときだけ載る）`}
                  </small>
                )}
              </div>
            </>
          ) : (
            <p className="op-muted">「＋ 新しく」で、スクリプトを足します。</p>
          )}
        </section>

        <section className="op-group">
          <h2>紙の見え方</h2>
          <Slider label="文字の大きさ" unit="pt" k="fontSize" value={L.fontSize} onChange={(v) => setLayout({ fontSize: v })} />
          <Slider label="行の高さ" unit="倍" k="lineHeight" value={L.lineHeight} onChange={(v) => setLayout({ lineHeight: v })} hint="大きくすると、行の間に区切りの線や読み方を書きこめる" />
          <Slider label="文と文の間" unit="字ぶん" k="gap" value={L.gap} onChange={(v) => setLayout({ gap: v })} />
          <Slider label="紙のまわりの余白" unit="mm" k="margin" value={L.margin} onChange={(v) => setLayout({ margin: v })} />

          <fieldset className="op-choice">
            <legend>書体</legend>
            <Radio name="font" checked={L.font === 'sans'} onChange={() => setLayout({ font: 'sans' })}>ゴシック（Arial など）</Radio>
            <Radio name="font" checked={L.font === 'serif'} onChange={() => setLayout({ font: 'serif' })}>明朝（Times など）</Radio>
            <Radio name="font" checked={L.font === 'ud'} onChange={() => setLayout({ font: 'ud' })}>読みやすい（UD・Verdana）</Radio>
          </fieldset>

          <fieldset className="op-choice">
            <legend>並べ方</legend>
            <Radio name="mode" checked={L.mode === 'line'} onChange={() => setLayout({ mode: 'line' })}>1 文ずつ改行</Radio>
            <Radio name="mode" checked={L.mode === 'paragraph'} onChange={() => setLayout({ mode: 'paragraph' })}>話す人ごとに 1 段落</Radio>
          </fieldset>

          <fieldset className="op-choice">
            <legend>そのほか</legend>
            <Check checked={L.split} onChange={(v) => setLayout({ split: v })}>長い行を、文（. ! ?）ごとに分ける</Check>
            <Check checked={L.numbers} onChange={(v) => setLayout({ numbers: v })}>文に番号を付ける</Check>
            <Check checked={L.speakerMark} onChange={(v) => setLayout({ speakerMark: v })}>話す人が変わるところに » を出す</Check>
            <Check checked={L.title} onChange={(v) => setLayout({ title: v })}>1 枚目の上に題名を出す</Check>
            <Check checked={L.pageNumbers} onChange={(v) => setLayout({ pageNumbers: v })}>紙の下に番号（1 / 3）</Check>
          </fieldset>
          <fieldset className="op-choice">
            <legend>語彙・チャンクを載せるところ</legend>
            <Radio name="vplace" checked={L.vocabPlace === 'page'} onChange={() => setLayout({ vocabPlace: 'page' })}>各ページの下（そのページで初めて出たもの）</Radio>
            <Radio name="vplace" checked={L.vocabPlace === 'end'} onChange={() => setLayout({ vocabPlace: 'end' })}>最後にまとめて</Radio>
            <Radio name="vplace" checked={L.vocabPlace === 'off'} onChange={() => setLayout({ vocabPlace: 'off' })}>載せない</Radio>
          </fieldset>
          {L.vocabPlace !== 'off' && (
            <>
              <Slider label="語彙の文字の大きさ" unit="pt" k="vocabSize" value={L.vocabSize} onChange={(v) => setLayout({ vocabSize: v })} />
              <fieldset className="op-choice">
                <Check checked={L.underline} onChange={(v) => setLayout({ underline: v })}>本文の、語彙に入れた語に下線</Check>
                {L.vocabPlace === 'end' && <Check checked={L.vocabNewPage} onChange={(v) => setLayout({ vocabNewPage: v })}>新しい紙から始める</Check>}
              </fieldset>
            </>
          )}

          <button type="button" className="op-link" onClick={() => setSaved((s) => ({ ...s, layout: DEFAULT_LAYOUT }))}>見え方をはじめに戻す</button>
        </section>
      </aside>

      <main className="op-main">
        <div className="op-toolbar">
          <span>
            A4 で <b>{pages.length || 1}</b> 枚・{blocks.length} 文{L.mode === 'paragraph' ? '（段落）' : ''}
            {overflow && <span className="op-warn">　入りきらない段落があります</span>}
          </span>
          <button type="button" className="op-primary" onClick={() => window.print()} disabled={!blocks.length}>
            印刷する
          </button>
        </div>
        <p className="op-tip">印刷の画面では、用紙を <b>A4</b>、倍率を <b>100%（既定）</b>にします。余白は「デフォルト」のままで大丈夫です。</p>
        <Sheets blocks={blocks} title={cur?.title ?? ''} vocab={vocab} layout={L} onPages={setPages} />
      </main>
    </div>
  )
}

function Slider(props: { label: string; unit: string; k: keyof typeof LIMITS; value: number; onChange: (v: number) => void; hint?: string }) {
  const lim = LIMITS[props.k]
  const digits = lim.step < 1 ? 1 : 0
  return (
    <label className="op-slider">
      <span className="op-slider-head">
        {props.label}
        <b>
          {props.value.toFixed(digits)} {props.unit}
        </b>
      </span>
      <span className="op-slider-row">
        <button type="button" aria-label={`${props.label}を小さく`} onClick={() => props.onChange(Math.max(lim.min, +(props.value - lim.step).toFixed(1)))}>−</button>
        <input type="range" min={lim.min} max={lim.max} step={lim.step} value={props.value} onChange={(e) => props.onChange(Number(e.target.value))} />
        <button type="button" aria-label={`${props.label}を大きく`} onClick={() => props.onChange(Math.min(lim.max, +(props.value + lim.step).toFixed(1)))}>＋</button>
      </span>
      {props.hint && <small>{props.hint}</small>}
    </label>
  )
}

function Radio(props: { name: string; checked: boolean; onChange: () => void; children: React.ReactNode }) {
  return (
    <label className="op-opt">
      <input type="radio" name={props.name} checked={props.checked} onChange={props.onChange} />
      {props.children}
    </label>
  )
}

function Check(props: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="op-opt">
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      {props.children}
    </label>
  )
}
