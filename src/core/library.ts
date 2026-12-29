// スクリプトの一覧: フォルダでまとめる・さがす・並べる・まとめて移す。画面なし・計算だけ

import { removeScript, titleOf, type Saved, type Script } from './store'

export type SortKey = 'title' | 'recent'

export type FolderGroup = {
  /** フォルダの名前（'' はフォルダなし） */
  name: string
  scripts: Script[]
}

/** 数を数として比べる（Q9 → Q10、1–50 → 51–100 の順） */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, 'ja', { numeric: true, sensitivity: 'base' })
}

/** 今あるフォルダの名前（名前の順。フォルダなしは入れない） */
export function folderNames(scripts: Script[]): string[] {
  return [...new Set(scripts.map((s) => s.folder).filter(Boolean))].sort(naturalCompare)
}

/** 一覧に出す題名。フォルダの名前で始まる題名は、その分を省く（「TOEIC 公式13 Part4 Q71–73」→「Q71–73」） */
export function shortTitle(s: Script): string {
  const t = titleOf(s)
  const f = s.folder.trim()
  if (!f || !t.startsWith(f)) return t
  const rest = t.slice(f.length).replace(/^[\s:：・\-–—|｜/]+/, '')
  return rest || t
}

/**
 * 元の動画・ページへのリンク。http(s) のものだけ（「www.」「youtu」で始まるものは https を付ける）。
 * YouTube なら「YouTube」、ほかはそのサイトの名前を出す
 */
export function sourceLink(url: string | undefined): { href: string; site: string; youtube: boolean } | null {
  let u = (url ?? '').trim()
  if (!u) return null
  if (/^(www\.|youtu\.be\/|youtube\.com\/|m\.youtube\.com\/)/i.test(u)) u = 'https://' + u
  if (!/^https?:\/\//i.test(u)) return null
  let host: string
  try {
    host = new URL(u).hostname.replace(/^(www|m)\./, '')
  } catch {
    return null
  }
  const youtube = host === 'youtube.com' || host === 'youtu.be'
  return { href: u, site: youtube ? 'YouTube' : host, youtube }
}

/** さがす言葉に合うか（空白で区切った言葉が、全部、題名・フォルダ・本文のどこかにある） */
export function matches(s: Script, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = `${titleOf(s)}\n${s.folder}\n${s.text}`.toLowerCase()
  return words.every((w) => hay.includes(w))
}

/** フォルダごとにまとめる。フォルダは名前の順（フォルダなしは最後）。中は題名の順か、新しい順 */
export function groupScripts(scripts: Script[], query = '', sort: SortKey = 'title'): FolderGroup[] {
  const by = new Map<string, Script[]>()
  for (const s of scripts) {
    if (!matches(s, query)) continue
    by.set(s.folder, [...(by.get(s.folder) ?? []), s])
  }
  const cmp = sort === 'recent' ? (a: Script, b: Script) => b.updatedAt - a.updatedAt : (a: Script, b: Script) => naturalCompare(shortTitle(a), shortTitle(b))
  return [...by.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : naturalCompare(a, b)))
    .map(([name, list]) => ({ name, scripts: [...list].sort(cmp) }))
}

/** 選んだスクリプトを、フォルダへ移す（'' でフォルダから出す） */
export function moveToFolder(saved: Saved, ids: Iterable<string>, folder: string, now: number): Saved {
  const set = new Set(ids)
  const f = folder.replace(/\s+/g, ' ').trim()
  return { ...saved, scripts: saved.scripts.map((s) => (set.has(s.id) && s.folder !== f ? { ...s, folder: f, updatedAt: now } : s)) }
}

/** フォルダの名前を変える（同じ名前のフォルダがあれば、1 つにまとまる） */
export function renameFolder(saved: Saved, from: string, to: string, now: number): Saved {
  return moveToFolder(
    saved,
    saved.scripts.filter((s) => s.folder === from).map((s) => s.id),
    to,
    now,
  )
}

/** 選んだスクリプトを、まとめて消す（消した印を残す） */
export function removeScripts(saved: Saved, ids: Iterable<string>, now: number): Saved {
  let next = saved
  for (const id of ids) next = removeScript(next, id, now)
  return next
}
