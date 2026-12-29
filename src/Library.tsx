// スクリプトの一覧。フォルダでまとめて、ファイルの一覧のように見る。さがす・並べる・まとめて移す・消す

import { useMemo, useState } from 'react'
import { folderNames, groupScripts, moveToFolder, removeScripts, renameFolder, shortTitle, type SortKey, sourceLink } from './core/library'
import type { Saved, Script } from './core/store'

type Props = {
  saved: Saved
  apply: (f: (s: Saved) => Saved) => void
  /** 選ぶ（右の見本が、そのスクリプトになる） */
  onSelect: (id: string) => void
  /** 選んで、文と語彙の画面へ */
  onEdit: (id: string) => void
  /** 新しいスクリプト（そのフォルダに） */
  onNew: (folder: string) => void
  /** そのスクリプトの文の数 */
  countOf: (s: Script) => number
  toast: (m: string) => void
}

/** 一覧の見え方（この端末だけ。同期しない） */
const UI_KEY = 'ondoku-print:ui:library'
type UiState = { sort: SortKey; closed: string[] }
function readUi(): UiState {
  try {
    const v = JSON.parse(localStorage.getItem(UI_KEY) ?? '{}') as Partial<UiState>
    return { sort: v.sort === 'recent' ? 'recent' : 'title', closed: Array.isArray(v.closed) ? v.closed.filter((x) => typeof x === 'string') : [] }
  } catch {
    return { sort: 'title', closed: [] }
  }
}
function writeUi(v: UiState) {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify(v))
  } catch {
    // 残せなくても、使える
  }
}

function when(ms: number): string {
  if (!ms) return ''
  const d = new Date(ms)
  const now = new Date()
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === now.toDateString()) return `今日 ${hm}`
  const y = new Date(now)
  y.setDate(now.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return `きのう ${hm}`
  return d.getFullYear() === now.getFullYear() ? `${d.getMonth() + 1}/${d.getDate()}` : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
}

const NO_FOLDER = 'フォルダなし'

export function Library({ saved, apply, onSelect, onEdit, onNew, countOf, toast }: Props) {
  const [query, setQuery] = useState('')
  const [ui, setUiState] = useState(readUi)
  const setUi = (patch: Partial<UiState>) =>
    setUiState((u) => {
      const next = { ...u, ...patch }
      writeUi(next)
      return next
    })
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [moveTo, setMoveTo] = useState('')
  const [renaming, setRenaming] = useState<{ from: string; to: string } | null>(null)

  const { scripts, currentId } = saved
  const groups = useMemo(() => groupScripts(scripts, query, ui.sort), [scripts, query, ui.sort])
  const folders = useMemo(() => folderNames(scripts), [scripts])
  const shown = groups.flatMap((g) => g.scripts.map((s) => s.id))
  const searching = query.trim() !== ''
  // 消えたスクリプトの印は外す
  const picked = [...checked].filter((id) => scripts.some((s) => s.id === id))
  const isOpen = (name: string) => searching || !ui.closed.includes(name)
  const toggleFolder = (name: string) => setUi({ closed: isOpen(name) ? [...ui.closed, name] : ui.closed.filter((n) => n !== name) })

  const check = (ids: string[], on: boolean) =>
    setChecked((c) => {
      const next = new Set(c)
      for (const id of ids) if (on) next.add(id)
      else next.delete(id)
      return next
    })
  const allOn = (ids: string[]) => ids.length > 0 && ids.every((id) => checked.has(id))
  const someOn = (ids: string[]) => ids.some((id) => checked.has(id))

  const move = (folder: string) => {
    const f = folder.replace(/\s+/g, ' ').trim()
    const n = picked.length
    apply((s) => moveToFolder(s, picked, f, Date.now()))
    setChecked(new Set())
    setMoveTo('')
    if (f) setUi({ closed: ui.closed.filter((x) => x !== f) })
    toast(f ? `${n} 件を「${f}」へ移しました` : `${n} 件をフォルダから出しました`)
  }
  const remove = () => {
    const n = picked.length
    if (!confirm(`選んだ ${n} 件のスクリプトを消しますか？（同期しているときは、ほかの端末からも消えます）`)) return
    apply((s) => removeScripts(s, picked, Date.now()))
    setChecked(new Set())
    toast(`${n} 件を消しました`)
  }
  const rename = () => {
    if (!renaming) return
    const to = renaming.to.replace(/\s+/g, ' ').trim()
    if (to && to !== renaming.from) {
      const merged = folders.includes(to)
      apply((s) => renameFolder(s, renaming.from, to, Date.now()))
      toast(merged ? `「${to}」にまとめました` : `フォルダの名前を「${to}」にしました`)
    }
    setRenaming(null)
  }

  return (
    <div className="op-lib">
      <div className="op-lib-top">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="さがす（題名・フォルダ・本文）" aria-label="スクリプトをさがす" />
        <button type="button" className="op-primary" onClick={() => onNew(scripts.find((s) => s.id === currentId)?.folder ?? '')}>
          ＋ 新しく
        </button>
      </div>

      <div className="op-lib-bar">
        <label className="op-check-all">
          <input
            type="checkbox"
            checked={allOn(shown)}
            ref={(el) => {
              if (el) el.indeterminate = !allOn(shown) && someOn(shown)
            }}
            onChange={(e) => check(shown, e.target.checked)}
            disabled={!shown.length}
          />
          {searching ? `見つかった ${shown.length} 件` : `全部で ${scripts.length} 件`}
        </label>
        <label className="op-lib-sort">
          並べ方
          <select value={ui.sort} onChange={(e) => setUi({ sort: e.target.value as SortKey })}>
            <option value="title">題名の順</option>
            <option value="recent">直した日の新しい順</option>
          </select>
        </label>
      </div>

      {picked.length > 0 && (
        <div className="op-lib-sel" role="region" aria-label="選んだスクリプト">
          <div className="op-lib-sel-head">
            <b>{picked.length} 件を選んでいます</b>
            <button type="button" className="op-link" onClick={() => setChecked(new Set())}>選ぶのをやめる</button>
          </div>
          <form
            className="op-lib-move"
            onSubmit={(e) => {
              e.preventDefault()
              if (moveTo.trim()) move(moveTo)
            }}
          >
            <input list="op-folder-names" value={moveTo} onChange={(e) => setMoveTo(e.target.value)} placeholder="フォルダの名前（新しくも作れる）" aria-label="移すフォルダ" />
            <button type="submit" disabled={!moveTo.trim()}>フォルダへ移す</button>
          </form>
          <div className="op-lib-sel-row">
            <button type="button" onClick={() => move('')}>フォルダから出す</button>
            <button type="button" className="op-danger" onClick={remove}>消す</button>
          </div>
        </div>
      )}
      <datalist id="op-folder-names">
        {folders.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>

      {scripts.length === 0 ? (
        <p className="op-lib-empty">
          まだスクリプトがありません。「＋ 新しく」で英文を貼るか、上の「同期・書き出し」→「読み込む」で、ファイルから取り込みます。
        </p>
      ) : groups.length === 0 ? (
        <p className="op-lib-empty">「{query}」に合うスクリプトはありません。</p>
      ) : (
        <div className="op-lib-list">
          {groups.map((g) => {
            const ids = g.scripts.map((s) => s.id)
            const open = isOpen(g.name)
            const label = g.name || NO_FOLDER
            return (
              <section key={g.name} className="op-folder" data-none={g.name ? undefined : ''}>
                {renaming?.from === g.name ? (
                  <form
                    className="op-folder-rename"
                    onSubmit={(e) => {
                      e.preventDefault()
                      rename()
                    }}
                  >
                    <input autoFocus value={renaming.to} onChange={(e) => setRenaming({ ...renaming, to: e.target.value })} aria-label="フォルダの新しい名前" onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)} />
                    <button type="submit">決める</button>
                    <button type="button" className="op-link" onClick={() => setRenaming(null)}>やめる</button>
                  </form>
                ) : (
                  <div className="op-folder-head">
                    <input
                      type="checkbox"
                      aria-label={`「${label}」の中を全部選ぶ`}
                      checked={allOn(ids)}
                      ref={(el) => {
                        if (el) el.indeterminate = !allOn(ids) && someOn(ids)
                      }}
                      onChange={(e) => check(ids, e.target.checked)}
                    />
                    <button type="button" className="op-folder-toggle" aria-expanded={open} onClick={() => toggleFolder(g.name)} disabled={searching}>
                      <span className="op-chev" aria-hidden="true" />
                      <FolderIcon open={open} none={!g.name} />
                      <span className="op-folder-name">{label}</span>
                      <span className="op-count">{g.scripts.length}</span>
                    </button>
                    {g.name && (
                      <button type="button" className="op-mini" onClick={() => setRenaming({ from: g.name, to: g.name })} title="フォルダの名前を変える">
                        名前を変える
                      </button>
                    )}
                  </div>
                )}
                {open && (
                  <ul className="op-files">
                    {g.scripts.map((s) => {
                      const cur = s.id === currentId
                      const title = shortTitle(s)
                      return (
                        <li key={s.id} className="op-file" aria-current={cur ? 'true' : undefined}>
                          <input type="checkbox" aria-label={`「${title}」を選ぶ`} checked={checked.has(s.id)} onChange={(e) => check([s.id], e.target.checked)} />
                          <button type="button" className="op-file-main" onClick={() => onSelect(s.id)} onDoubleClick={() => onEdit(s.id)} title="右に見本を出す（2 回押すと、文と語彙を直す）">
                            <span className="op-file-title">{title}</span>
                            <span className="op-file-meta">
                              {countOf(s)} 文{s.vocab.trim() ? `・語彙 ${s.vocab.split('\n').filter((l) => l.trim()).length}` : ''}
                              {sourceLink(s.url) && <span className="op-file-link" title={s.url}>{sourceLink(s.url)?.youtube ? '▶ 動画' : 'リンク'}</span>}
                              <span className="op-file-date">{when(s.updatedAt)}</span>
                            </span>
                          </button>
                          <button type="button" className="op-file-edit" onClick={() => onEdit(s.id)}>
                            直す
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            )
          })}
        </div>
      )}
      <p className="op-lib-tip">
        押すと、右に見本が出ます。「直す」で、文と語彙を直します。左の□で選ぶと、まとめてフォルダへ移したり、消したりできます。
      </p>
    </div>
  )
}

function FolderIcon({ open, none }: { open: boolean; none: boolean }) {
  if (none)
    return (
      <svg className="op-folder-icon" viewBox="0 0 20 20" aria-hidden="true">
        <path d="M5 2.5h7l3.5 3.5v11.5h-10.5z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        <path d="M12 2.5v3.5h3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
    )
  return (
    <svg className="op-folder-icon" viewBox="0 0 20 20" aria-hidden="true">
      {open ? (
        <path d="M2 5.5v10.5h13.5l2.5-7h-12.5l-2.5 7M2 5.5v-1.5h5l1.5 1.5h6.5v3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      ) : (
        <path d="M2 4h5l1.5 1.5h9.5v10.5h-16z" fill="currentColor" fillOpacity="0.15" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      )}
    </svg>
  )
}
