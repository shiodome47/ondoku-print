// スクリプトと設定を、このブラウザの中（localStorage）に残す。
// 書き出したファイル・同期でも、同じ形（Payload）を使う。合わせるときは、どちらも消さない

import { DEFAULT_LAYOUT, readLayout, type Layout } from './layout'

export type Script = {
  id: string
  title: string
  text: string
  /** 語彙・チャンク（1 行に 1 つ。「語 = 意味」） */
  vocab: string
  /** フォルダ（一覧でまとめる名前。空ならフォルダなし） */
  folder: string
  /** 元の動画・ページ（YouTube など）の URL。画面にリンクを出す（印刷には出ない） */
  url?: string
  /** 最後に直した時刻（ミリ秒） */
  updatedAt: number
}

/** 消したスクリプトの印（同期で、ほかの端末から戻ってこないように） */
export type Deleted = { id: string; at: number }

export type Saved = {
  scripts: Script[]
  deleted: Deleted[]
  /** いま開いているスクリプト（この端末だけ。同期しない） */
  currentId: string | null
  layout: Layout
  /** 紙の見え方を最後に変えた時刻 */
  layoutAt: number
}

export const EMPTY: Saved = { scripts: [], deleted: [], currentId: null, layout: DEFAULT_LAYOUT, layoutAt: 0 }

/** 書き出し・同期で送る形 */
export type Payload = {
  app: 'ondoku-print'
  version: 1
  scripts: Script[]
  deleted: Deleted[]
  layout: Layout
  layoutAt: number
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

function readScripts(v: unknown): Script[] {
  if (!Array.isArray(v)) return []
  const seen = new Set<string>()
  return v.flatMap((s): Script[] => {
    if (!s || typeof s !== 'object') return []
    const x = s as Partial<Record<keyof Script, unknown>>
    if (typeof x.id !== 'string' || !x.id || typeof x.text !== 'string' || seen.has(x.id)) return []
    seen.add(x.id)
    const url = typeof x.url === 'string' ? x.url.trim() : ''
    // この版が知らない欄も、そのまま残す（新しい版で足した欄を、古い版のタブや端末が消さないように）
    const { url: _url, ...rest } = s as Record<string, unknown>
    return [
      {
        ...rest,
        id: x.id,
        title: typeof x.title === 'string' ? x.title : '',
        text: x.text,
        vocab: typeof x.vocab === 'string' ? x.vocab : '',
        folder: typeof x.folder === 'string' ? x.folder.replace(/\s+/g, ' ').trim() : '',
        ...(url ? { url } : {}),
        updatedAt: num(x.updatedAt),
      },
    ]
  })
}

function readDeleted(v: unknown): Deleted[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((d): Deleted[] => {
    if (!d || typeof d !== 'object') return []
    const x = d as Partial<Record<keyof Deleted, unknown>>
    return typeof x.id === 'string' && x.id ? [{ id: x.id, at: num(x.at) }] : []
  })
}

/** 保存してあったものを読む（こわれていたら、はじめから） */
export function readSaved(v: unknown): Saved {
  if (!v || typeof v !== 'object') return EMPTY
  const o = v as Partial<Record<keyof Saved, unknown>>
  const scripts = readScripts(o.scripts)
  const currentId = typeof o.currentId === 'string' && scripts.some((s) => s.id === o.currentId) ? o.currentId : (scripts[0]?.id ?? null)
  const layoutAt = num(o.layoutAt)
  // 見え方を一度も変えていなければ、いまのはじめの値を使う（はじめの値を直したときに、届くように）
  return { scripts, deleted: readDeleted(o.deleted), currentId, layout: layoutAt ? readLayout(o.layout) : DEFAULT_LAYOUT, layoutAt }
}

/** 書き出し・同期で送る形にする */
export function toPayload(s: Saved): Payload {
  return { app: 'ondoku-print', version: 1, scripts: s.scripts, deleted: s.deleted, layout: s.layout, layoutAt: s.layoutAt }
}

/** 書き出したファイル・同期の中身を読む。この形でなければ null */
export function readPayload(v: unknown): Payload | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Partial<Record<keyof Payload, unknown>>
  if (o.app !== 'ondoku-print' || !Array.isArray(o.scripts)) return null
  return { app: 'ondoku-print', version: 1, scripts: readScripts(o.scripts), deleted: readDeleted(o.deleted), layout: readLayout(o.layout), layoutAt: num(o.layoutAt) }
}

/**
 * ファイルを読みこんだあと: ファイルに URL があり、手元の同じスクリプト（本文が同じ）に URL が無ければ、URL を付ける。
 * 付けたものは今の時刻にする（同期で、URL の無い古い中身に負けないように）
 */
export function fillUrls(s: Saved, file: Script[], now: number): Saved {
  const urls = new Map(file.filter((f) => f.url).map((f) => [f.id, f]))
  let changed = false
  const scripts = s.scripts.map((x) => {
    const f = urls.get(x.id)
    if (!f || x.url || f.text !== x.text) return x
    changed = true
    return { ...x, url: f.url, updatedAt: Math.max(now, x.updatedAt + 1) }
  })
  return changed ? { ...s, scripts } : s
}

/**
 * 同期先の中身で置きかえるとき: 手元に URL があり、同期先の同じスクリプトに無く、同期先のほうが新しくなければ、URL を残す。
 * （URL を知らない古い版の画面は、時刻を変えずに URL だけ落とす。新しい版で URL を消したときは、時刻が新しくなる）
 */
export function keepUrls(local: Script[], remote: Script[]): { scripts: Script[]; changed: boolean } {
  const mine = new Map(local.filter((l) => l.url).map((l) => [l.id, l]))
  let changed = false
  const scripts = remote.map((r) => {
    const l = mine.get(r.id)
    if (!l || r.url || r.updatedAt > l.updatedAt) return r
    changed = true
    return { ...r, url: l.url }
  })
  return { scripts, changed }
}

/**
 * 2 つを合わせる（どちらかを選ばない）。
 * - 同じスクリプトは、あとで直したほう
 * - 片方にしか無いものは残す。ただし、消した印のほうが新しければ消す
 * - 紙の見え方は、あとで変えたほう
 */
export function merge(local: Saved, other: Pick<Saved, 'scripts' | 'deleted' | 'layout' | 'layoutAt'>): Saved {
  const del = new Map<string, number>()
  for (const d of [...local.deleted, ...other.deleted]) del.set(d.id, Math.max(del.get(d.id) ?? 0, d.at))
  const byId = new Map<string, Script>()
  for (const s of [...local.scripts, ...other.scripts]) {
    const cur = byId.get(s.id)
    // 同じ時刻なら、URL のあるほう（URL を知らない古い画面が、読みこみや同期で URL を落とすことがあるため）
    if (!cur || s.updatedAt > cur.updatedAt || (s.updatedAt === cur.updatedAt && !cur.url && s.url)) byId.set(s.id, s)
  }
  const scripts = [...byId.values()].filter((s) => !(del.has(s.id) && del.get(s.id)! >= s.updatedAt))
  // 消した印は、そのスクリプトがもう無いものだけ残す
  const deleted = [...del.entries()].filter(([id]) => !scripts.some((s) => s.id === id)).map(([id, at]) => ({ id, at }))
  const useOther = other.layoutAt > local.layoutAt
  const currentId = local.currentId && scripts.some((s) => s.id === local.currentId) ? local.currentId : (scripts[0]?.id ?? null)
  return {
    scripts,
    deleted,
    currentId,
    layout: useOther ? other.layout : local.layout,
    layoutAt: Math.max(local.layoutAt, other.layoutAt),
  }
}

/** スクリプトを消す（消した印を残す） */
export function removeScript(s: Saved, id: string, now: number): Saved {
  const scripts = s.scripts.filter((x) => x.id !== id)
  return {
    ...s,
    scripts,
    deleted: [...s.deleted.filter((d) => d.id !== id), { id, at: now }],
    currentId: s.currentId === id ? (scripts[0]?.id ?? null) : s.currentId,
  }
}

/** 中身が同じか（同期で受け取ったものが、手元と同じなら、何もしない） */
export function samePayload(a: Saved, b: Saved): boolean {
  return JSON.stringify(toPayload(a)) === JSON.stringify(toPayload(b))
}

/** 題名が無いときの名前（1 行目から） */
export function titleOf(s: Script): string {
  if (s.title.trim()) return s.title.trim()
  const first = s.text.split('\n').map((l) => l.replace(/^(?:»|≫|>>)\s*/, '').trim()).find(Boolean)
  if (!first) return '（題名なし）'
  return first.length > 40 ? first.slice(0, 40) + '…' : first
}
