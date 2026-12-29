import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BLANK_LEVELS, DEFAULT_LAYOUT, LIMITS, blankLabel, type Layout } from './core/layout'
import { parseScript, splitSentences } from './core/parse'
import type { Page } from './core/paginate'
import { readSaved, removeScript, samePayload, titleOf, type Saved, type Script } from './core/store'
import { firstAppearance, parseVocab, type VocabItem } from './core/vocab'
import { DataPanel, JoinDialog } from './DataPanel'
import { Library } from './Library'
import { folderNames, shortTitle, sourceLink } from './core/library'
import { useNewVersion } from './version'
import { loadDict } from './dict'
import { meaningOf, type DictIndex } from './packages/eiwa'
import { Sheets } from './Sheets'
import { initSync, markDirty, takeJoinKey, useSync } from './sync'

// v2: リンクの欄を足す前の版のタブ（v1 に書く）と、置き場所を分ける。
// 古い版のタブは、知らない欄（url）を落として書き戻すので、同じ場所を使うと、開いたままの古いタブがリンクを消してしまう
const KEY = 'ondoku-print:v2'
const OLD_KEY = 'ondoku-print:v1'

const SAMPLE_VOCAB = `community garden = 地域の菜園
plant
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
    // はじめて v2 で開いたときは、v1 の中身を引き継ぐ（v1 は消さない）
    const raw = localStorage.getItem(KEY) ?? localStorage.getItem(OLD_KEY)
    if (raw) return readSaved(JSON.parse(raw))
  } catch {
    // 読めなければ、はじめから
  }
  const first: Script = { id: newId(), title: 'ためしの文', text: SAMPLE, vocab: SAMPLE_VOCAB, folder: '', updatedAt: Date.now() }
  return { scripts: [first], deleted: [], currentId: first.id, layout: DEFAULT_LAYOUT, layoutAt: 0 }
}

/** 残す。できなかったら false（容量がいっぱい、など） */
function store(s: Saved): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
    return true
  } catch {
    return false
  }
}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

export function App() {
  const [saved, setSaved] = useState<Saved>(load)
  const stale = useNewVersion()
  const [pages, setPages] = useState<Page[]>([])
  const [saveFailed, setSaveFailed] = useState(false)
  const [panel, setPanel] = useState(false)
  const [message, setMessage] = useState('')
  const [joinKey, setJoinKey] = useState(takeJoinKey) // 端末追加の URL で開いたとき（参加するかを、画面で確かめる）
  const sync = useSync()
  const timer = useRef(0)
  const scriptBox = useRef<HTMLTextAreaElement>(null)
  const previewTop = useRef<HTMLElement>(null)
  const [syncTipHidden, setSyncTipHidden] = useState(() => {
    try {
      return localStorage.getItem(SYNC_TIP_KEY) === '1'
    } catch {
      return false
    }
  })
  const hideSyncTip = () => {
    setSyncTipHidden(true)
    try {
      localStorage.setItem(SYNC_TIP_KEY, '1')
    } catch {
      // 残せなくても、いまは閉じる
    }
  }
  const [tab, setTabState] = useState<Tab>(readTab)
  const setTab = (t: Tab) => {
    setTabState(t)
    try {
      localStorage.setItem(TAB_KEY, t)
    } catch {
      // 残せなくても、使える
    }
  }
  const { scripts, layout: L } = saved
  const cur = scripts.find((s) => s.id === saved.currentId) ?? null

  // いちばん新しい中身（同期が読む）と、同期に知らせなくてよい中身（開いたとき・同期やほかのタブから受け取ったもの）
  const latest = useRef(saved)
  const quiet = useRef(saved)
  latest.current = saved
  const receive = useCallback((next: Saved) => {
    latest.current = next
    quiet.current = next
    setSaved(next)
  }, [])

  // 残す（少し待ってから。打つたびに書かない）。中身が変わっていれば、同期に知らせる
  useEffect(() => {
    if (!samePayload(quiet.current, saved)) markDirty()
    quiet.current = saved
    const t = setTimeout(() => setSaveFailed(!store(saved)), 300)
    return () => clearTimeout(t)
  }, [saved])

  useEffect(() => initSync({ get: () => latest.current, receive }), [receive])

  // 開いているタブで、端末追加の URL を開いたとき（# のあとだけが変わり、読み込み直さない）
  useEffect(() => {
    const on = () => {
      const k = takeJoinKey()
      if (k) setJoinKey(k)
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  // ほかのタブで直したら、こちらにも映す
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key !== KEY || !e.newValue) return
      try {
        const next = readSaved(JSON.parse(e.newValue))
        receive({ ...next, currentId: next.scripts.some((s) => s.id === latest.current.currentId) ? latest.current.currentId : next.currentId })
      } catch {
        // 読めなければ、そのまま
      }
    }
    window.addEventListener('storage', on)
    return () => window.removeEventListener('storage', on)
  }, [receive])

  const toast = useCallback((m: string) => {
    setMessage(m)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMessage(''), 3000)
  }, [])

  const setLayout = (patch: Partial<Layout>) => setSaved((s) => ({ ...s, layout: { ...s.layout, ...patch }, layoutAt: Date.now() }))
  const setScript = (patch: Partial<Script>) =>
    setSaved((s) => ({ ...s, scripts: s.scripts.map((x) => (x.id === s.currentId ? { ...x, ...patch, updatedAt: Date.now() } : x)) }))
  // 新しいスクリプト。開いているものが空なら、それを使う（空のものを増やさない）。貼る欄へ移る
  const addScript = (folder = cur?.folder ?? '') => {
    if (!cur || cur.title.trim() || cur.text.trim() || cur.vocab.trim()) {
      const s: Script = { id: newId(), title: '', text: '', vocab: '', folder, updatedAt: Date.now() }
      setSaved((v) => ({ ...v, scripts: [s, ...v.scripts], currentId: s.id }))
    } else if (cur.folder !== folder) {
      setScript({ folder })
    }
    setTab('edit')
    setTimeout(() => {
      scriptBox.current?.focus()
      scriptBox.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    })
  }
  const deleteScript = () => {
    if (!cur) return
    if (!confirm(`「${titleOf(cur)}」を消しますか？（同期しているときは、ほかの端末からも消えます）`)) return
    setSaved((v) => removeScript(v, cur.id, Date.now()))
    setTab('list')
  }
  const select = (id: string) => setSaved((s) => ({ ...s, currentId: id }))
  // スマホ（見本が一覧の下にある）では、選んだら見本へ動く
  const selectAndShow = (id: string) => {
    select(id)
    if (window.matchMedia('(max-width: 800px)').matches) setTimeout(() => previewTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  const edit = (id: string) => {
    select(id)
    setTab('edit')
  }

  const blocks = useMemo(() => parseScript(cur?.text ?? '', { mode: L.mode, split: L.split }), [cur?.text, L.mode, L.split])
  const written = useMemo(() => parseVocab(cur?.vocab ?? ''), [cur?.vocab])
  // 意味を書いていない語は、辞書の意味を載せる（辞書は、要るときだけ読む）
  const [dict, setDict] = useState<DictIndex | 'loading' | 'error' | null>(null)
  const needDict = written.some((v) => !v.meaning)
  const wantDict = L.vocabPlace !== 'off' && L.autoMeaning && needDict
  const fetchDict = useCallback(() => {
    setDict((d) => (d && d !== 'error' ? d : 'loading'))
    return loadDict().then(
      (idx) => {
        setDict(idx)
        return idx
      },
      () => {
        setDict('error')
        return null
      },
    )
  }, [])
  useEffect(() => {
    if (wantDict && dict === null) void fetchDict()
  }, [wantDict, dict, fetchDict])
  const vocab: VocabItem[] = useMemo(
    () => (wantDict && dict instanceof Map ? written.map((v) => (v.meaning ? v : { ...v, meaning: meaningOf(dict, v.term) })) : written),
    [written, wantDict, dict],
  )
  // 辞書の意味を、語彙の欄に書き入れる（あとで自分で短くできるように）
  const fillMeanings = async () => {
    if (!cur) return
    const idx = dict instanceof Map ? dict : await fetchDict()
    if (!idx) return toast('辞書を読めませんでした。電波のあるところで、もう一度ためしてください')
    let n = 0
    const lines = cur.vocab.split('\n').map((line) => {
      const [item] = parseVocab(line)
      if (!item || item.meaning) return line
      const m = meaningOf(idx, item.term)
      if (!m) return line
      n++
      return `${item.term} = ${m}`
    })
    setScript({ vocab: lines.join('\n') })
    toast(n ? `${n} 語の意味を、辞書から入れました` : '辞書に見つかる語がありませんでした（意味が空の語だけ入れます）')
  }
  const noMeaning = wantDict && dict instanceof Map ? vocab.filter((v) => !v.meaning).map((v) => v.term) : []
  const missing = useMemo(() => {
    const f = firstAppearance(blocks.map((b) => b.text), written)
    return written.filter((_, i) => f[i] === null).map((v) => v.term)
  }, [blocks, written])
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

  // 1 行に文がいくつも入っている（段落のまま貼った）のに、文ごとに分けていない
  const canSplit = L.mode === 'line' && !L.split && blocks.some((b) => !b.label && splitSentences(b.text).length > 1)
  const print = () => {
    if (overflow && !confirm('1 枚に入りきらない段落があります。はみ出したところは印刷されません。\nこのまま印刷しますか？（「1 文ずつ改行」にするか、文字を小さくすると入ります）')) return
    window.print()
  }

  // 一覧に出す、それぞれの文の数（いまの並べ方で）
  const counts = useMemo(() => new Map(scripts.map((s) => [s.id, parseScript(s.text, { mode: L.mode, split: L.split }).length])), [scripts, L.mode, L.split])
  const source = sourceLink(cur?.url)
  const folders = useMemo(() => folderNames(scripts), [scripts])
  const overflow = pages.some((p) => p.overflow)

  return (
    <div className="op-app">
      <aside className="op-panel">
        <header className="op-head">
          <div className="op-head-row">
            <h1>音読プリント</h1>
            <button type="button" className="op-sync-btn" onClick={() => setPanel(true)}>
              {sync.on ? (
                <>
                  <span className="op-dot" data-state={sync.status?.state ?? 'syncing'} aria-hidden="true" />
                  {sync.status?.state === 'error' ? '同期できていません' : '同期しています'}
                </>
              ) : (
                '同期・書き出し'
              )}
            </button>
          </div>
          {stale && (
            <p className="op-newver">
              <span>
                新しい版が出ました。<b>開き直してください</b>（古い版のままだと、新しい欄が消えることがあります）
              </span>
              <button type="button" onClick={() => location.reload()}>開き直す</button>
            </p>
          )}
          {saveFailed && <p className="op-warn-text">この端末に保存できませんでした。「同期・書き出し」から、控えをファイルに書き出してください。</p>}
        </header>

        <nav className="op-tabs" role="tablist" aria-label="左の画面">
          <TabButton id="list" tab={tab} setTab={setTab}>
            一覧<span className="op-tab-count">{scripts.length}</span>
          </TabButton>
          <TabButton id="edit" tab={tab} setTab={setTab}>文と語彙</TabButton>
          <TabButton id="look" tab={tab} setTab={setTab}>紙の見え方</TabButton>
        </nav>

        {tab === 'list' && (
          <section className="op-group" role="tabpanel" aria-label="一覧">
            {!sync.on && !syncTipHidden && (
              <div className="op-sync-tip">
                <p>
                  <b>このブラウザの中だけ</b>に残っています。ほかのブラウザやスマホでも使うときは、同期をはじめます。
                </p>
                <div>
                  <button type="button" onClick={() => setPanel(true)}>同期をはじめる</button>
                  <button type="button" className="op-link" onClick={hideSyncTip}>このお知らせを閉じる</button>
                </div>
              </div>
            )}
            <Library saved={saved} apply={setSaved} onSelect={selectAndShow} onEdit={edit} onNew={addScript} countOf={(s) => counts.get(s.id) ?? 0} toast={toast} />
          </section>
        )}

        {tab === 'edit' && (
        <section className="op-group" role="tabpanel" aria-label="文と語彙">
          {cur ? (
            <>
              <div className="op-crumb">
                <button type="button" className="op-back" onClick={() => setTab('list')}>‹ 一覧</button>
                <span className="op-crumb-path">
                  {cur.folder || 'フォルダなし'}
                  <span aria-hidden="true"> › </span>
                  <b>{shortTitle(cur)}</b>
                </span>
              </div>
              <label className="op-field">
                <span>題名</span>
                <input value={cur.title} placeholder="例: TOEIC 公式問題集 13 Test 1 Part 4" onChange={(e) => setScript({ title: e.target.value })} />
              </label>
              <label className="op-field">
                <span>フォルダ（一覧でまとめる名前。空ならフォルダなし）</span>
                <input list="op-folder-names-edit" value={cur.folder} placeholder="例: ALL IN ONE" onChange={(e) => setScript({ folder: e.target.value })} onBlur={(e) => setScript({ folder: e.target.value.replace(/\s+/g, ' ').trim() })} />
                <datalist id="op-folder-names-edit">
                  {folders.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </label>
              <label className="op-field">
                <span>元の動画・ページの URL（あれば。画面にリンクが出る。印刷には出ない）</span>
                <input type="url" inputMode="url" value={cur.url ?? ''} placeholder="例: https://www.youtube.com/watch?v=…" onChange={(e) => setScript({ url: e.target.value })} onBlur={(e) => setScript({ url: e.target.value.trim() })} />
              </label>
              <label className="op-field">
                <span>スクリプト（LingQ などからコピーして、そのまま貼る。行の頭の » は、話す人が変わる印）</span>
                <textarea ref={scriptBox} value={cur.text} rows={12} spellCheck={false} onChange={(e) => setScript({ text: e.target.value })} placeholder="ここに英文を貼る" />
              </label>
              {canSplit && (
                <p className="op-hint">
                  1 行に、文がいくつも入っています。
                  <button type="button" onClick={() => setLayout({ split: true })}>文ごとに改行する</button>
                </p>
              )}
              <div className="op-field">
                <span className="op-field-head">
                  語彙・チャンク
                  <span className="op-field-btns">
                    <button type="button" onClick={addSelection}>本文で選んだところを足す</button>
                    <button type="button" onClick={() => void fillMeanings()} disabled={!needDict || dict === 'loading'}>
                      {dict === 'loading' ? '辞書を読んでいます…' : '辞書の意味を書き入れる'}
                    </button>
                  </span>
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
                {written.length > 0 && (
                  <small className={missing.length ? 'op-warn-text' : 'op-muted'}>
                    本文で見つかった: {written.length - missing.length} / {written.length}
                    {missing.length > 0 && `（見つからない: ${missing.join('・')}。本文のあとに載せるときだけ載る）`}
                  </small>
                )}
                {wantDict && dict === 'error' && <small className="op-warn-text">辞書を読めませんでした。意味の空いた語は、意味なしで載ります。</small>}
                {noMeaning.length > 0 && <small className="op-muted">辞書に無い語（意味なしで載る）: {noMeaning.join('・')}</small>}
              </div>
              <div className="op-edit-foot">
                <button type="button" onClick={() => addScript()}>＋ 同じフォルダに新しく</button>
                <button type="button" className="op-danger" onClick={deleteScript}>このスクリプトを消す</button>
              </div>
            </>
          ) : (
            <div className="op-lib-empty">
              <p>開いているスクリプトがありません。</p>
              <button type="button" className="op-primary" onClick={() => addScript('')}>＋ 新しく</button>
            </div>
          )}
        </section>
        )}

        {tab === 'look' && (
        <section className="op-group" role="tabpanel" aria-label="紙の見え方">
          <h3 className="op-sub">文字と行</h3>
          <Slider label="文字の大きさ" unit="pt" k="fontSize" value={L.fontSize} onChange={(v) => setLayout({ fontSize: v })} />
          <Slider label="行の高さ" unit="倍" k="lineHeight" value={L.lineHeight} onChange={(v) => setLayout({ lineHeight: v })} hint="大きくすると、行の間に区切りの線や読み方を書きこめる" />
          <Slider label="文と文の間" unit="字ぶん" k="gap" value={L.gap} onChange={(v) => setLayout({ gap: v })} />
          <Slider label="紙のまわりの余白" unit="mm" k="margin" value={L.margin} onChange={(v) => setLayout({ margin: v })} />

          <h3 className="op-sub">書体と並べ方</h3>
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
            <Check checked={L.numbers} onChange={(v) => setLayout({ numbers: v })}>文に番号を付ける（行の頭に「12. 」と書いた番号は、いつも出る）</Check>
            <Check checked={L.speakerMark} onChange={(v) => setLayout({ speakerMark: v })}>話す人が変わるところに » を出す</Check>
            <Check checked={L.title} onChange={(v) => setLayout({ title: v })}>1 枚目の上に題名を出す</Check>
            <Check checked={L.pageNumbers} onChange={(v) => setLayout({ pageNumbers: v })}>紙の下に番号（1 / 3）</Check>
          </fieldset>
          <h3 className="op-sub">語彙・チャンク</h3>
          <fieldset className="op-choice">
            <legend>載せるところ</legend>
            <Radio name="vplace" checked={L.vocabPlace === 'end' && !L.vocabNewPage} onChange={() => setLayout({ vocabPlace: 'end', vocabNewPage: false })}>本文のあとに続けて</Radio>
            <Radio name="vplace" checked={L.vocabPlace === 'end' && L.vocabNewPage} onChange={() => setLayout({ vocabPlace: 'end', vocabNewPage: true })}>本文のあと、新しい紙に</Radio>
            <Radio name="vplace" checked={L.vocabPlace === 'page'} onChange={() => setLayout({ vocabPlace: 'page' })}>各ページの下（何枚にもなる長い文むけ。本文の間に入る）</Radio>
            <Radio name="vplace" checked={L.vocabPlace === 'off'} onChange={() => setLayout({ vocabPlace: 'off' })}>載せない</Radio>
          </fieldset>
          {L.vocabPlace !== 'off' && (
            <>
              <Slider label="語彙の文字の大きさ" unit="pt" k="vocabSize" value={L.vocabSize} onChange={(v) => setLayout({ vocabSize: v })} />
              <fieldset className="op-choice">
                <Check checked={L.underline} onChange={(v) => setLayout({ underline: v })}>本文の、語彙に入れた語に下線</Check>
                <Check checked={L.autoMeaning} onChange={(v) => setLayout({ autoMeaning: v })}>意味を書いていない語は、辞書の意味を載せる</Check>
              </fieldset>
            </>
          )}

          <button type="button" className="op-link" onClick={() => setSaved((s) => ({ ...s, layout: DEFAULT_LAYOUT, layoutAt: Date.now() }))}>見え方をはじめに戻す</button>
        </section>
        )}
      </aside>

      <main className="op-main" ref={previewTop}>
        <div className="op-toolbar">
          <span>
            A4 で <b>{pages.length || 1}</b> 枚・{blocks.length} 文{L.mode === 'paragraph' ? '（段落）' : ''}
            {overflow && <span className="op-warn">　入りきらない段落があります</span>}
          </span>
          {source && (
            <a className="op-source" href={source.href} target="_blank" rel="noopener noreferrer">
              {source.youtube ? '▶ ' : ''}{source.site} で見る ↗
            </a>
          )}
          <button type="button" className="op-primary" onClick={print} disabled={!blocks.length}>
            印刷する
          </button>
        </div>
        <div className="op-blankbar" role="group" aria-label="穴埋め">
          <b>穴埋め</b>
          <span className="op-seg">
            {BLANK_LEVELS.map((v) => (
              <button key={v} type="button" aria-pressed={L.blank === v} onClick={() => setLayout({ blank: v })}>
                {blankLabel(v)}
              </button>
            ))}
          </span>
          {L.blank > 0 && (
            <>
              <button type="button" onClick={() => setLayout({ blankSeed: L.blankSeed + 1 })} title="同じ割合のまま、空けるところを入れ替える">
                空けるところを変える
              </button>
              <label>
                <input type="checkbox" checked={L.blankHint} onChange={(e) => setLayout({ blankHint: e.target.checked })} />
                頭の文字を残す
              </label>
              <label>
                <input type="checkbox" checked={L.blankFaint} onChange={(e) => setLayout({ blankFaint: e.target.checked })} />
                うすい色で見せる
              </label>
            </>
          )}
        </div>
        <p className="op-tip">印刷の画面では、用紙を <b>A4</b>、倍率を <b>100%（既定）</b>にします。余白は「デフォルト」のままで大丈夫です。</p>
        <PreviewGuard>
          <Sheets blocks={blocks} title={cur?.title ?? ''} vocab={vocab} layout={L} onPages={setPages} />
        </PreviewGuard>
      </main>

      {panel && <DataPanel saved={saved} replace={setSaved} onClose={() => setPanel(false)} toast={toast} />}
      {joinKey && <JoinDialog syncKey={joinKey} localCount={scripts.length} onClose={() => setJoinKey(null)} toast={toast} />}
      <div className="op-toast" role="status" aria-live="polite" data-show={message ? '' : undefined}>
        {message}
      </div>
    </div>
  )
}

const SYNC_TIP_KEY = 'ondoku-print:ui:sync-tip-hidden'
type Tab = 'list' | 'edit' | 'look'
const TAB_KEY = 'ondoku-print:ui:tab'
function readTab(): Tab {
  try {
    const t = localStorage.getItem(TAB_KEY)
    return t === 'edit' || t === 'look' ? t : 'list'
  } catch {
    return 'list'
  }
}

function TabButton(props: { id: Tab; tab: Tab; setTab: (t: Tab) => void; children: ReactNode }) {
  const on = props.id === props.tab
  return (
    <button type="button" role="tab" aria-selected={on} className="op-tab" onClick={() => props.setTab(props.id)}>
      {props.children}
    </button>
  )
}

/** 見本で思わぬことが起きても、左の欄（書いたスクリプト）は消さずに残す */
class PreviewGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(e: unknown) {
    console.error(e)
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="op-guard">
        <p>見本を出せませんでした。書いたスクリプトは、この端末に残っています。</p>
        <button type="button" onClick={() => this.setState({ failed: false })}>もう一度出す</button>
      </div>
    )
  }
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

function Radio(props: { name: string; checked: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label className="op-opt">
      <input type="radio" name={props.name} checked={props.checked} onChange={props.onChange} />
      {props.children}
    </label>
  )
}

function Check(props: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="op-opt">
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      {props.children}
    </label>
  )
}
