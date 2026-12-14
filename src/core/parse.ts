// 貼った文を、印刷するかたまり（1 文・1 段落）に分ける。画面なし・計算だけ

/** 印刷する 1 かたまり */
export type Block = {
  /** 文（» などの印はとってある） */
  text: string
  /** 話す人が変わるところ（» で始まっていた） */
  speaker: boolean
  /** 1 からの番号 */
  n: number
  /** 行の頭に書いてあった番号（「12. 」→ 12）。教材の通し番号など */
  label?: string
}

export type ParseOptions = {
  /** line: 1 行（1 文）ずつ。paragraph: » から次の » までを 1 つの段落にまとめる */
  mode: 'line' | 'paragraph'
  /** 長い行を、文（. ! ?）ごとに分ける（YouTube の文字起こしのように、改行の無い文のとき） */
  split: boolean
}

// 話す人が変わる印（LingQ の » と、よく使われる形）
const SPEAKER = /^(?:»|≫|>>|＞＞)\s*/

// 行の頭の番号（「12. 」「12) 」「12．」）。通し番号として、そのまま出す
const LABEL = /^(\d{1,4})(?:[.)]\s+|[．）]\s*)/

// 文の終わりのあとでも、切らない言葉（Mr. Smith・U.S. など）
const ABBR = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|No|Inc|Ltd|Co|Corp|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)|\b[A-Z](?:\.[A-Z])*)\.$/

/** 1 つの文を、文の終わり（. ! ? と、そのあとの空白）で分ける */
export function splitSentences(text: string): string[] {
  const out: string[] = []
  let start = 0
  const re = /[.!?]+["'”’)\]]*\s+/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const end = m.index + m[0].length
    const piece = text.slice(start, end).trim()
    const next = text[end]
    // 次が小文字・数字なら、文の途中（3.5 など）
    if (!next || /[a-z0-9]/.test(next)) continue
    if (ABBR.test(piece)) continue
    out.push(piece)
    start = end
  }
  const rest = text.slice(start).trim()
  if (rest) out.push(rest)
  return out
}

/** 貼った文を、かたまりの一覧にする */
export function parseScript(raw: string, opt: ParseOptions): Block[] {
  const lines: { text: string; speaker: boolean; label?: string }[] = []
  for (const line of raw.replace(/\r\n?/g, '\n').split('\n')) {
    let text = line.replace(/\s+/g, ' ').trim()
    if (!text) continue
    let label: string | undefined
    const takeLabel = () => {
      const m = LABEL.exec(text)
      if (m && text.length > m[0].length) {
        label = m[1]
        text = text.slice(m[0].length)
      }
    }
    takeLabel()
    const speaker = SPEAKER.test(text)
    if (speaker) text = text.replace(SPEAKER, '').trim()
    if (!label) takeLabel()
    if (!text) continue
    // 番号の付いた行は、1 つの番号で 1 かたまり（文ごとに分けない）
    if (opt.split && !label) {
      splitSentences(text).forEach((s, i) => lines.push({ text: s, speaker: speaker && i === 0 }))
    } else {
      lines.push({ text, speaker, label })
    }
  }

  let items = lines
  if (opt.mode === 'paragraph') {
    items = []
    for (const l of lines) {
      const last = items[items.length - 1]
      if (last && !l.speaker && !l.label) last.text += ' ' + l.text
      else items.push({ ...l })
    }
  }
  return items.map((it, i) => ({ ...it, n: i + 1 }))
}
