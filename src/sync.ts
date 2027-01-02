/**
 * 端末どうしの同期（shiodome-sync）。だんどり帳（shiodome47/dandori-cho）の src/sync.ts と同じ作り。
 * - スクリプトと紙の見え方を 1 つにまとめて、暗号にして預ける。サーバーは中身を読めない
 * - 2 つの端末で別々に直したときは、どちらかを選ばせず、両方を合わせる（core/store.ts の merge）。
 *   片方にしか無いものは残り、消したものは消えたまま
 * - 同期キーは、この端末のブラウザの中（localStorage）に置く
 * - 同期のクライアントは npm の @shiodome47/sync-client（直すなら shiodome-sync のリポジトリの client/ で）
 */
import { useSyncExternalStore } from 'react'
import { merge, readPayload, toPayload, type Saved, keepUrls } from './core/store'
import { AutoSync, SyncClient, generateSyncKey, isValidSyncKey, readSyncKeyFromHash, type SyncStatus, type VersionInfo } from '@shiodome47/sync-client'

const ENDPOINT = (import.meta.env.VITE_SYNC_ENDPOINT as string | undefined) ?? 'https://sync.shiodome47.com'
const APP = 'ondoku'
const KEY = 'ondoku-print/sync/key'
// 同期の状態（版番号・未送信の印）の置き場所。古い版のタブ（OLD_PREFIX を使う）と分ける。
// 同じ場所だと、こちらが付けた未送信の印を見て、古い版のタブが自分の古い中身を送ってしまう
const PREFIX = 'ondoku-print/sync2'
const OLD_PREFIX = 'ondoku-print/sync'

/** アプリの側が渡す窓口。今の中身を読む・同期で受け取った中身に置き換える */
export type SyncHost = { get(): Saved; receive(next: Saved): void }

export type SyncView = { on: boolean; status: SyncStatus | null }

let host: SyncHost | null = null
let client: SyncClient | null = null
let auto: AutoSync | null = null
let view: SyncView = { on: false, status: null }
const listeners = new Set<() => void>()

function setView(next: SyncView): void {
  view = next
  for (const f of listeners) f()
}

export function useSync(): SyncView {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    () => view,
  )
}

function savedKey(): string | null {
  try {
    const k = localStorage.getItem(KEY)
    return k && isValidSyncKey(k) ? k : null
  } catch {
    return null
  }
}

const makeClient = (syncKey: string) => new SyncClient({ endpoint: ENDPOINT, app: APP, syncKey })

function open(syncKey: string): AutoSync {
  auto?.stop()
  const c = makeClient(syncKey)
  client = c
  auto = new AutoSync({
    client: c,
    storePrefix: PREFIX,
    exportData: async () => toPayload(host!.get()),
    // 手元に送っていない変更が無いときだけ呼ばれる。同期先の中身に置き換える（開いていたスクリプトは、そのまま）
    importData: async (value) => {
      const p = readPayload(value)
      if (!p) throw new Error('同期先のデータを読めませんでした')
      const cur = host!.get()
      // URL を知らない古い版の画面（ほかの端末）が落とした URL は、手元のものを残して、送り直す
      const kept = keepUrls(cur.scripts, p.scripts)
      if (kept.changed) auto?.markDirty()
      p.scripts = kept.scripts
      host!.receive({ ...cur, scripts: p.scripts, deleted: p.deleted, layout: p.layout, layoutAt: p.layoutAt, currentId: p.scripts.some((s) => s.id === cur.currentId) ? cur.currentId : (p.scripts[0]?.id ?? null) })
    },
    // 両方で直したとき: ほかの端末の中身を読んで、この端末の中身と合わせてから送る（どちらも消さない）
    onConflict: async () => {
      const remote = await c.pull()
      const theirs = remote && readPayload(remote.value)
      if (theirs) host!.receive(merge(host!.get(), theirs))
      return 'local'
    },
    onStatus: (status) => {
      if (client === c) setView({ on: true, status })
    },
  })
  setView({ on: true, status: null })
  return auto
}

/**
 * 同期の状態を、古い置き場所から 1 回だけ引き継ぐ。
 * 未送信の印を付けておく（はじめの同期を、同期先の中身での置きかえではなく、合わせる形にするため）
 */
function migrateState(): void {
  try {
    if (localStorage.getItem(`${PREFIX}:migrated`)) return
    localStorage.setItem(`${PREFIX}:migrated`, '1')
    for (const k of ['revision', 'updatedAt', 'retired']) {
      const v = localStorage.getItem(`${OLD_PREFIX}:${k}`)
      if (v !== null) localStorage.setItem(`${PREFIX}:${k}`, v)
    }
    if (localStorage.getItem(`${OLD_PREFIX}:revision`) !== null) localStorage.setItem(`${PREFIX}:dirty`, '1')
  } catch {
    // 使えなければ、そのまま
  }
}

/** アプリを開いたときに 1 回。同期キーがあれば、同期を始める */
export function initSync(h: SyncHost): void {
  host = h
  migrateState()
  const key = savedKey()
  if (key && !auto) void open(key).start()
}

/** 中身を直したら呼ぶ。少し待って、まとめて送る */
export function markDirty(): void {
  auto?.markDirty()
}

export function syncNow(): void {
  void auto?.syncNow()
}

/** この端末から、同期をはじめる（新しい同期キーを作る） */
export async function beginSync(): Promise<void> {
  const key = generateSyncKey()
  localStorage.setItem(KEY, key)
  const a = open(key)
  a.reset()
  await a.start()
}

/** 端末追加の URL・同期キーの文字から、同期キーを取り出す。読めなければ null */
export function parseKeyInput(text: string): string | null {
  const t = text.trim()
  if (isValidSyncKey(t)) return t
  const hash = t.indexOf('#')
  return hash < 0 ? null : readSyncKeyFromHash(t.slice(hash))
}

/** 開いた URL に、端末追加の同期キーが付いていれば取り出して、URL からは消す。今と同じキーなら null */
export function takeJoinKey(): string | null {
  const key = readSyncKeyFromHash(location.hash)
  if (!key) return null
  history.replaceState(null, '', location.pathname + location.search)
  return key === savedKey() ? null : key
}

/**
 * ほかの端末の同期に参加する。同期先にデータが無い・取り替え済みのキーなら、参加しない。
 * この端末にあるスクリプトは、同期先のものと合わせて残す。
 */
export async function joinSync(key: string): Promise<'ok' | 'missing' | 'retired'> {
  const c = makeClient(key)
  if (!(await c.exists())) return 'missing'
  if (await c.isRetired()) return 'retired'
  localStorage.setItem(KEY, key)
  const a = open(key)
  // 前の同期の版番号を持ち越さない。この端末に中身があれば「直した」ことにして、置き換えではなく、合わせる
  a.reset()
  if (host && host.get().scripts.length > 0) a.markDirty()
  await a.start()
  return 'ok'
}

/** この端末を、同期から外す（この端末のスクリプトも、同期先のデータも、消えない） */
export function leaveSync(): void {
  auto?.stop()
  auto?.reset()
  auto = null
  client = null
  try {
    localStorage.removeItem(KEY)
  } catch {
    // 消せなくても、外れた扱いにする
  }
  setView({ on: false, status: null })
}

/** ほかの端末を足すための URL（同期キーは # のあとに置くので、サーバーには送られない） */
export function joinUrl(): string | null {
  const key = savedKey()
  return key ? `${location.origin}/#sync=${key}` : null
}

// ---------- 前の版にもどす ----------

export async function listVersions(): Promise<VersionInfo[]> {
  return client ? client.versions() : []
}

/** 前の版の、スクリプトの数（中身を確かめてから戻すため）。読めなければ null */
export async function countVersion(revision: number): Promise<number | null> {
  const v = await client?.pullVersion(revision)
  const p = v ? readPayload(v.value) : null
  return p ? p.scripts.length : null
}

/** 前の版を、いちばん新しい版にして、この端末にも取り込む（今の版は、控えに残る） */
export async function restoreVersion(revision: number): Promise<void> {
  if (!client || !auto) return
  const meta = await client.meta()
  if (!meta) return
  await client.restoreVersion(revision, meta.revision)
  // この端末のまだ送っていない変更と合わせず、戻した版に置き換える
  auto.reset()
  await auto.syncNow()
}
