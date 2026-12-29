// 新しい版を出したことに気づく。古い版のまま開いているタブが、新しい版で足した欄を消さないように、開き直してもらう
import { useEffect, useState } from 'react'

const ASSET = /assets\/index-[A-Za-z0-9_-]+\.js/

function current(): string | null {
  for (const s of Array.from(document.scripts)) {
    const m = s.src.match(ASSET)
    if (m) return m[0]
  }
  return null
}

/** 新しい版が出ていれば true（開発中は、いつも false） */
export function useNewVersion(): boolean {
  const [stale, setStale] = useState(false)
  useEffect(() => {
    const mine = current()
    if (!mine) return
    let busy = false
    const check = async () => {
      if (busy || document.visibilityState !== 'visible') return
      busy = true
      try {
        const r = await fetch('/', { cache: 'no-store' })
        const m = (await r.text()).match(ASSET)
        if (m && m[0] !== mine) setStale(true)
      } catch {
        // つながらないときは、そのまま
      } finally {
        busy = false
      }
    }
    const t = window.setInterval(check, 10 * 60 * 1000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
    }
  }, [])
  return stale
}
