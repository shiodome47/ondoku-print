// 「同期・書き出し」の画面。控えのファイル（書き出す・読み込む）と、端末どうしの同期

import { useEffect, useRef, useState, type ReactNode } from 'react'
import QRCode from 'qrcode'
import { fillUrls, merge, readPayload, toPayload, type Saved } from './core/store'
import type { VersionInfo } from '@shiodome47/sync-client'
import { beginSync, countVersion, joinSync, joinUrl, leaveSync, listVersions, parseKeyInput, restoreVersion, syncNow, useSync } from './sync'

export type Toast = (message: string) => void

const time = (ms: number) => new Date(ms).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

type Props = {
  saved: Saved
  /** 読み込んだファイルを合わせた中身にする */
  replace: (next: Saved) => void
  onClose: () => void
  toast: Toast
}

export function DataPanel({ saved, replace, onClose, toast }: Props) {
  const file = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ ...toPayload(saved), build: __BUILD__ }, null, 1)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `ondoku-print-${today()}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast('控えを書き出しました')
  }

  const load = async (f: File) => {
    setError('')
    try {
      const p = readPayload(JSON.parse(await f.text()))
      if (!p) {
        setError('このファイルは、音読プリントの控えではないようです。')
        return
      }
      const before = new Set(saved.scripts.map((s) => s.id))
      const next = fillUrls(merge(saved, p), p.scripts, Date.now())
      const added = next.scripts.filter((s) => !before.has(s.id)).length
      replace(next)
      toast(`読み込みました（新しいスクリプト ${added} 件。今あるものは消していません）`)
    } catch {
      setError('ファイルを読めませんでした。')
    } finally {
      if (file.current) file.current.value = ''
    }
  }

  return (
    <div className="op-dialog-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="op-dialog" role="dialog" aria-modal="true" aria-labelledby="dp-title">
        <div className="op-dialog-head">
          <h2 id="dp-title">同期・書き出し</h2>
          <button type="button" onClick={onClose}>とじる</button>
        </div>

        <h3>ほかのブラウザ・端末と同期する</h3>
        <SyncRows count={saved.scripts.length} toast={toast} />

        <h3>控えのファイル（書き出す・読み込む）</h3>
        <Row
          name="書き出す"
          action={<button type="button" onClick={download}>書き出す</button>}
        >
          全部のスクリプト（{saved.scripts.length} 件）と紙の見え方を、1 つのファイル（.json）にして、端末に保存します。
        </Row>
        <Row
          name="読み込む"
          action={
            <>
              <button type="button" onClick={() => file.current?.click()}>ファイルを選ぶ</button>
              <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && void load(e.target.files[0])} />
            </>
          }
        >
          書き出したファイルを読み込みます。<b>今あるスクリプトは消えません。</b>同じスクリプトは、あとで直したほうになります。
          {error && <p className="op-error">{error}</p>}
        </Row>

        <p className="op-build">この画面の版: {buildLabel()}</p>
      </div>
    </div>
  )
}

/** この画面を作った日時（この端末の時刻で） */
function buildLabel(): string {
  const d = new Date(__BUILD__)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function Row({ name, children, action }: { name: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="op-set-row">
      <div className="op-set-name">{name}</div>
      <div className="op-set-info">{children}</div>
      <div className="op-set-act">{action}</div>
    </div>
  )
}

function SyncRows({ count, toast }: { count: number; toast: Toast }) {
  const { on, status } = useSync()
  const [busy, setBusy] = useState(false)
  const [joining, setJoining] = useState(false)
  const [adding, setAdding] = useState(false)
  const [input, setInput] = useState('')
  const [error, setError] = useState('')

  const run = async (f: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await f()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'うまくいきませんでした')
    } finally {
      setBusy(false)
    }
  }

  const join = () =>
    run(async () => {
      const key = parseKeyInput(input)
      if (!key) {
        setError('URL（または同期キー）を読めませんでした。もとの端末の URL を、全部コピーして貼ってください。')
        return
      }
      const r = await joinSync(key)
      if (r === 'missing') return setError('この同期は、見つかりませんでした。')
      if (r === 'retired') return setError('この同期キーは、取り替えられています。もとの端末で、新しい URL を出してください。')
      setInput('')
      setJoining(false)
      toast('同期に参加しました')
    })

  if (!on)
    return (
      <>
        <Row
          name="同期"
          action={
            <button type="button" className="op-primary" disabled={busy} onClick={() => void run(beginSync)}>
              はじめる
            </button>
          }
        >
          <b>していません。</b>スクリプトは、このブラウザの中だけにあります。はじめると、ほかのブラウザやスマホでも、同じスクリプトを使えます（直すと、ほかにも届きます）。スクリプトは、この端末の中で暗号にしてから預けるので、サーバーは中身を読めません。
          {!joining && error && <p className="op-error">{error}</p>}
        </Row>
        <Row
          name="ほかの端末の同期に、つなぐ"
          action={
            <button type="button" aria-expanded={joining} onClick={() => setJoining(!joining)}>
              {joining ? 'とじる' : 'つなぐ'}
            </button>
          }
        >
          もう同期をはじめた端末があるとき。この端末のスクリプト（{count} 件）は消えず、合わせて、ほかの端末にも入ります。
          {joining && (
            <div className="op-join-form">
              <label htmlFor="join-input">もとの端末の「ほかの端末を足す」に出ている URL を、貼り付けます。</label>
              <input id="join-input" type="text" value={input} onChange={(e) => setInput(e.target.value)} autoComplete="off" spellCheck={false} />
              <button type="button" disabled={busy || !input.trim()} onClick={() => void join()}>
                {busy ? '確かめています…' : 'この URL で、つなぐ'}
              </button>
              {error && <p className="op-error">{error}</p>}
            </div>
          )}
        </Row>
      </>
    )

  return (
    <>
      <Row name="同期" action={<button type="button" onClick={syncNow}>いま同期する</button>}>
        <span className="op-sync-status" data-state={status?.state}>
          {status === null || status.state === 'syncing' || status.state === 'conflict' ? (
            '同期しています…'
          ) : status.state === 'error' ? (
            `できていません（${status.message}）。この端末の中には、保存されています。`
          ) : (
            <>
              <b>しています。</b>最後に合わせたのは {status.lastSyncedAt ? time(status.lastSyncedAt) : 'さきほど'}
            </>
          )}
        </span>
      </Row>
      <Row
        name="ほかの端末を足す"
        action={
          <button type="button" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            {adding ? 'とじる' : 'QR を出す'}
          </button>
        }
      >
        スマホなら、カメラで QR を読みます。同じ PC の別のブラウザ（Chrome と Safari など）なら、「URL をコピー」して、そのブラウザのアドレス欄に貼って開きます。「参加する」を押すと、スクリプトが入ります。
        {adding && <AddDevice toast={toast} />}
      </Row>
      <Versions toast={toast} />
      <Row
        name="同期をやめる"
        action={
          <button
            type="button"
            onClick={() => {
              if (!window.confirm('この端末を、同期から外します。よろしいですか？')) return
              leaveSync()
              toast('同期をやめました')
            }}
          >
            外す
          </button>
        }
      >
        この端末を、同期から外します。この端末のスクリプトも、ほかの端末のスクリプトも、消えません。
      </Row>
    </>
  )
}

function AddDevice({ toast }: { toast: Toast }) {
  const url = joinUrl()
  const [qr, setQr] = useState('')
  useEffect(() => {
    if (url) void QRCode.toDataURL(url, { margin: 2, width: 440 }).then(setQr, () => setQr(''))
  }, [url])
  if (!url) return null
  return (
    <div className="op-add-device">
      {qr && <img src={qr} alt="ほかの端末を足すための QR" width="180" height="180" />}
      <div>
        <p className="op-url">{url}</p>
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(url).then(
              () => toast('URL をコピーしました'),
              () => toast('コピーできませんでした'),
            )
          }
        >
          URL をコピー
        </button>
        <p>
          <b>この QR・URL は、人に見せない・送らないでください。</b>知っている人は、スクリプトを全部、読み書きできます。
        </p>
      </div>
    </div>
  )
}

const KIND = { auto: '', shrink: '（大きく減る前）', restore: '（もどす前）' }

function Versions({ toast }: { toast: Toast }) {
  const [list, setList] = useState<VersionInfo[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = () => {
    setError('')
    listVersions().then(setList, (e) => setError(e instanceof Error ? e.message : '読めませんでした'))
  }

  const restore = async (v: VersionInfo) => {
    setBusy(true)
    setError('')
    try {
      const n = await countVersion(v.revision)
      if (n === null) return setError('この版は、読めませんでした。')
      if (!window.confirm(`${time(v.updatedAt)} の版（スクリプト ${n} 件）にもどします。今の中身は、控えに残ります。よろしいですか？`)) return
      await restoreVersion(v.revision)
      toast('前の版にもどしました')
      load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'もどせませんでした')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Row
      name="前の版にもどす"
      action={
        <button type="button" onClick={() => (list === null ? load() : setList(null))}>
          {list === null ? '前の版を見る' : 'とじる'}
        </button>
      }
    >
      まちがって消した・上書きしたとき。サーバーが、上書きされる前の版を、30 日まで残しています（1 時間に 1 つくらい）。
      {list !== null &&
        (list.length === 0 ? (
          <p>前の版は、まだありません。</p>
        ) : (
          <ul className="op-versions">
            {list.map((v) => (
              <li key={v.revision}>
                <span>
                  {time(v.updatedAt)}
                  {KIND[v.kind]}
                </span>
                <button type="button" disabled={busy} onClick={() => void restore(v)}>
                  もどす
                </button>
              </li>
            ))}
          </ul>
        ))}
      {error && <p className="op-error">{error}</p>}
    </Row>
  )
}

/** 端末追加の URL で開いたとき。開いただけでは参加せず、ここで確かめる */
export function JoinDialog({ syncKey, localCount, onClose, toast }: { syncKey: string; localCount: number; onClose: () => void; toast: Toast }) {
  const { on } = useSync()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const join = async () => {
    setBusy(true)
    setError('')
    try {
      const r = await joinSync(syncKey)
      if (r === 'missing') setError('この同期は、見つかりませんでした。もとの端末で、もう一度 URL を出してください。')
      else if (r === 'retired') setError('この同期キーは、取り替えられています。もとの端末で、新しい URL を出してください。')
      else {
        toast('同期に参加しました')
        onClose()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '参加できませんでした')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="op-dialog-back">
      <div className="op-dialog op-dialog-small" role="dialog" aria-modal="true" aria-labelledby="join-title">
        <h2 id="join-title">ほかの端末の同期に、参加しますか？</h2>
        <p>
          端末を足すための URL で開きました。参加すると、その端末のスクリプトが、この端末にも入ります。
          <b>自分で出した URL のときだけ</b>、参加してください。
        </p>
        {localCount > 0 && <p>この端末にあるスクリプト（{localCount} 件）は消えません。合わせて、ほかの端末にも入ります。</p>}
        {on && <p>いま使っている同期からは、外れます。</p>}
        {error && <p className="op-error">{error}</p>}
        <div className="op-dialog-actions">
          <button type="button" className="op-primary" autoFocus onClick={onClose}>
            参加しない
          </button>
          <button type="button" disabled={busy} onClick={() => void join()}>
            {busy ? '確かめています…' : '参加する'}
          </button>
        </div>
      </div>
    </div>
  )
}
