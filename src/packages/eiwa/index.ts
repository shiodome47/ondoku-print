// 英和辞書を引く計算だけ。画面もブラウザの API も使わない。
// もとは、ちょっと辞書（shiodome47/chottojisho）の src/lookup.js。辞書は ejdict（パブリックドメイン）

export type Entry = { head: string; meaning: string }
/** 小文字の見出し語 → 項目 */
export type DictIndex = Map<string, Entry[]>

/**
 * 辞書のテキスト（「見出し語 \t 意味」が 1 行ずつ）から、引くための表を作る。
 * 先に渡したテキストの意味が、先に出る。
 */
export function buildIndex(texts: string[]): DictIndex {
  const index: DictIndex = new Map()
  for (const text of texts) {
    for (const line of text.split('\n')) {
      const tab = line.indexOf('\t')
      if (tab <= 0 || line.startsWith('#')) continue
      const meaning = line.slice(tab + 1).trim()
      if (!meaning) continue
      // 「color,colour」のように、つづりの違う語がカンマで並んでいる
      for (const raw of line.slice(0, tab).split(',')) {
        const head = raw.trim()
        if (!head) continue
        const key = head.toLowerCase()
        const list = index.get(key)
        if (!list) index.set(key, [{ head, meaning }])
        else {
          const same = list.find((e) => e.head === head)
          if (same) same.meaning += ' / ' + meaning
          else list.push({ head, meaning })
        }
      }
    }
  }
  return index
}

const VOWEL = /[aeiou]/

/** 語尾が同じ子音 2 つ（stopp など）なら、1 つ取る */
function undouble(s: string): string | null {
  const n = s.length
  return n >= 3 && s[n - 1] === s[n - 2] && !VOWEL.test(s[n - 1]) ? s.slice(0, -1) : null
}

/**
 * 変化した形（pursuing・studies・bigger など）から、元の形の候補を並べる。
 * はじめは、そのままの形。辞書にあるかどうかは見ない。
 */
export function candidates(word: string): string[] {
  let w = word.toLowerCase().replace(/’/g, "'")
  const out = [w]
  const add = (...list: (string | null)[]) => {
    for (const s of list) if (s && s.length >= 2 && !out.includes(s)) out.push(s)
  }
  if (w.endsWith("'s")) add((w = w.slice(0, -2)))
  else if (w.endsWith("s'")) add((w = w.slice(0, -1)))

  if (w.endsWith('ies')) add(w.slice(0, -3) + 'y')
  if (w.endsWith('s') && !w.endsWith('ss')) add(w.slice(0, -1))
  if (w.endsWith('es')) add(w.slice(0, -2))

  if (w.endsWith('ied')) add(w.slice(0, -3) + 'y')
  if (w.endsWith('ed')) {
    const stem = w.slice(0, -2)
    add(w.slice(0, -1), stem, undouble(stem))
  }
  if (w.endsWith('ing')) {
    const stem = w.slice(0, -3)
    add(stem, stem + 'e', undouble(stem))
    if (stem.endsWith('y')) add(stem.slice(0, -1) + 'ie') // lying → lie
  }
  if (w.endsWith('ier')) add(w.slice(0, -3) + 'y')
  if (w.endsWith('iest')) add(w.slice(0, -4) + 'y')
  if (w.endsWith('er')) {
    const stem = w.slice(0, -2)
    add(stem, w.slice(0, -1), undouble(stem))
  }
  if (w.endsWith('est')) {
    const stem = w.slice(0, -3)
    add(stem, w.slice(0, -2), undouble(stem))
  }
  if (w.endsWith('ily')) add(w.slice(0, -3) + 'y')
  if (w.endsWith('ly')) add(w.slice(0, -2))
  return out
}

/** 1 語を引く。そのままの形が先、元の形が後。多くて 3 つ */
export function lookupWord(index: DictIndex, word: string): Entry[] {
  const found: Entry[] = []
  for (const cand of candidates(word)) {
    for (const entry of index.get(cand) ?? []) if (!found.includes(entry)) found.push(entry)
    if (found.length >= 3) break
  }
  return found.slice(0, 3)
}

/**
 * 選んだ文字を引く。
 * - 1 語: その語（無ければ元の形）
 * - 2〜4 語: まず全体を熟語として引き、無ければ 1 語ずつ
 */
export function lookup(index: DictIndex, text: string): Entry[] {
  const words = text.replace(/’/g, "'").match(/[A-Za-z][A-Za-z'-]*/g)
  if (!words || words.length > 4) return []
  if (words.length > 1) {
    const phrase = index.get(words.join(' ').toLowerCase())
    if (phrase) return phrase.slice(0, 3)
  }
  const out: Entry[] = []
  for (const word of words) {
    let found = lookupWord(index, word)
    if (!found.length && word.includes('-')) found = word.split('-').flatMap((part) => (part ? lookupWord(index, part) : []))
    for (const entry of found) if (!out.includes(entry)) out.push(entry)
  }
  return out
}

/**
 * 紙に載せる短い意味にする。はじめの 2 つの意味まで（長ければ 1 つ）。
 * 『』（大事な訳の印）・〈U〉〈C〉のような文法の印・( ) のことわり書きはとる。1 つの意味の中は 3 語まで
 */
export function shortMeaning(meaning: string, maxLength = 36): string {
  const s = meaning
    .replace(/〈[A-Z]〉/g, '')
    .replace(/[『』]/g, '')
    .replace(/\([^()]*\)/g, '') // (動物に対して)・(そうほん) のような、ことわり書きと読み方
    .replace(/\s+/g, ' ')
    .trim()
  const parts = s
    .split(/\s*\/\s*/)
    .map((p) => p.split(/\s*[,，・]\s*/).filter(Boolean).slice(0, 3).join(', ').trim()) // 1 つの意味の中は、3 語まで
    .filter(Boolean)
  if (!parts.length) return ''
  let out = parts.slice(0, 2).join(' / ')
  if (out.length > maxLength) out = parts[0]
  if (out.length > maxLength) out = out.slice(0, maxLength) + '…'
  return out
}

const GAP = /^(?:~|〜|～|\.\.\.|…)$/

/**
 * 語彙の欄に書いた語・チャンクの、紙に載せる意味。見つからなければ ''。
 * - 1 語: 変化した形も引く（stopped → stop）
 * - 2 語以上: 熟語として辞書にあるときだけ（1 語ずつの意味を並べると、まちがった意味になるため）
 * - ~ のあるチャンク（let ~ know）: 引かない
 */
export function meaningOf(index: DictIndex, term: string): string {
  const t = term.trim()
  const words = t.split(/\s+/)
  if (!t || words.some((w) => GAP.test(w))) return ''
  if (words.length > 1) {
    const e = index.get(t.toLowerCase())?.[0]
    return e ? shortMeaning(e.meaning) : ''
  }
  if (!/^[A-Za-z][A-Za-z'’-]*$/.test(t)) return ''
  const e = lookupWord(index, t)[0]
  return e ? shortMeaning(e.meaning) : ''
}
