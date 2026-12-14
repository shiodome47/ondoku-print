import { describe, expect, it } from 'vitest'
import { buildIndex, candidates, lookup, meaningOf, shortMeaning } from './index'

const index = buildIndex([
  'durable\t自分で足した意味',
  [
    'durable\t耐久力のある,もちのよい / 永く続く',
    'stop\t〈動いているもの〉を『止める』 / 〈供給など〉を停止する / …を阻止する',
    'study\t『勉強』 / 研究',
    'color,colour\t色',
    'look forward to\t…を楽しみに待つ',
    'visibility\t〈U〉目に見えること / 〈U〉可視度, 視界',
  ].join('\n'),
])

describe('eiwa', () => {
  it('変化した形から、元の形の候補', () => {
    expect(candidates('stopped')).toContain('stop')
    expect(candidates('studies')).toContain('study')
    expect(candidates('making')).toContain('make')
  })
  it('引く: 先に渡した辞書が先・つづりの違い・熟語', () => {
    expect(lookup(index, 'durable').map((e) => e.meaning)[0]).toBe('自分で足した意味 / 耐久力のある,もちのよい / 永く続く')
    expect(lookup(index, 'colour')[0].meaning).toBe('色')
    expect(lookup(index, 'look forward to')[0].meaning).toBe('…を楽しみに待つ')
  })
  it('短い意味: 2 つまで・印をとる・長ければ 1 つ', () => {
    expect(shortMeaning('〈U〉目に見えること / 〈U〉可視度, 視界')).toBe('目に見えること / 可視度, 視界')
    expect(shortMeaning('(動物に対して)植物,草木・(樹木に対して)草,草本(そうほん) / 工場')).toBe('植物, 草木, 草 / 工場')
    expect(shortMeaning('『勉強』 / 研究')).toBe('勉強 / 研究')
    expect(shortMeaning('あ'.repeat(20) + ' / ' + 'い'.repeat(20))).toBe('あ'.repeat(20))
    expect(shortMeaning('う'.repeat(50), 10)).toBe('う'.repeat(10) + '…')
  })
  it('語彙の意味: 1 語は元の形も・熟語は全体だけ・~ は引かない', () => {
    expect(meaningOf(index, 'stopped')).toBe('〈動いているもの〉を止める / 〈供給など〉を停止する')
    expect(meaningOf(index, 'look forward to')).toBe('…を楽しみに待つ')
    expect(meaningOf(index, 'stop study')).toBe('')
    expect(meaningOf(index, 'let ~ know')).toBe('')
    expect(meaningOf(index, 'zzzz')).toBe('')
  })
})
