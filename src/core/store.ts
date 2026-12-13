// スクリプトと設定を、このブラウザの中（localStorage）に残す

import { DEFAULT_LAYOUT, readLayout, type Layout } from './layout'

export type Script = {
  id: string
  title: string
  text: string
  /** 語彙・チャンク（1 行に 1 つ。「語 = 意味」） */
  vocab: string
  /** 最後に直した時刻（ミリ秒） */
  updatedAt: number
}

export type Saved = {
  scripts: Script[]
  currentId: string | null
  layout: Layout
}

export const EMPTY: Saved = { scripts: [], currentId: null, layout: DEFAULT_LAYOUT }

/** 保存してあったものを読む（こわれていたら、はじめから） */
export function readSaved(v: unknown): Saved {
  if (!v || typeof v !== 'object') return EMPTY
  const o = v as Partial<Record<keyof Saved, unknown>>
  const scripts: Script[] = Array.isArray(o.scripts)
    ? o.scripts.flatMap((s): Script[] => {
        if (!s || typeof s !== 'object') return []
        const x = s as Partial<Record<keyof Script, unknown>>
        if (typeof x.id !== 'string' || typeof x.text !== 'string') return []
        return [{ id: x.id, title: typeof x.title === 'string' ? x.title : '', text: x.text, vocab: typeof x.vocab === 'string' ? x.vocab : '', updatedAt: typeof x.updatedAt === 'number' ? x.updatedAt : 0 }]
      })
    : []
  const currentId = typeof o.currentId === 'string' && scripts.some((s) => s.id === o.currentId) ? o.currentId : (scripts[0]?.id ?? null)
  return { scripts, currentId, layout: readLayout(o.layout) }
}

/** 題名が無いときの名前（1 行目から） */
export function titleOf(s: Script): string {
  if (s.title.trim()) return s.title.trim()
  const first = s.text.split('\n').map((l) => l.replace(/^(?:»|≫|>>)\s*/, '').trim()).find(Boolean)
  if (!first) return '（題名なし）'
  return first.length > 40 ? first.slice(0, 40) + '…' : first
}
