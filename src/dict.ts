// 辞書を、要るときに 1 回だけ読みこむ（大きい: 約 4MB。ふだんは読まない）

import { buildIndex, type DictIndex } from './packages/eiwa'

let loading: Promise<DictIndex> | null = null

export function loadDict(): Promise<DictIndex> {
  loading ??= Promise.all(
    ['/dict/extra.txt', '/dict/ejdict.txt'].map((path) =>
      fetch(path).then((r) => {
        if (!r.ok) throw new Error(`辞書を読めませんでした（${r.status}）`)
        return r.text()
      }),
    ),
  ).then(buildIndex, (e) => {
    loading = null // 次に要るときに、もう一度ためす
    throw e
  })
  return loading
}
