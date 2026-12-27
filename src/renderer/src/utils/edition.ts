import type { WorkItem } from '../../../shared/types'

/** 取作品自身对应的语言版本标签（优先按展示 RJ 与 language_editions.workno 精确匹配） */
export function workEditionLabel(work: WorkItem | null | undefined): string {
  if (!work) return ''
  const rj = (work.rj || '').toUpperCase()
  const list = work.languageEditions ?? []
  if (rj) {
    const hit = list.find((l) => (l.workno || '').toUpperCase() === rj)
    if (hit) return hit.label || hit.lang || ''
  }
  const first = list[0]
  return first ? first.label || first.lang || '' : ''
}

/** 同源分组键：优先 edition_id，没有则退回作品自身 id */
export function editionGroupKey(work: WorkItem): string {
  const rj = (work.rj || '').toUpperCase()
  const list = work.languageEditions ?? []
  const self = rj ? list.find((l) => (l.workno || '').toUpperCase() === rj) : null
  const id = self?.editionId || list.find((l) => l.editionId > 0)?.editionId || 0
  return id > 0 ? `edition:${id}` : `work:${work.id || work.rj || work.title}`
}

/** 归一化语言代码：zh-cn / zh-tw / ja / ko 等，用于筛选 */
export function langBucket(labelOrLang: string): 'zh-cn' | 'zh-tw' | 'ja' | 'ko' | 'other' {
  const s = (labelOrLang || '').toLowerCase()
  if (!s) return 'other'
  if (s.includes('简') || s.includes('hans') || s === 'zh-cn' || s === 'chi_hans') return 'zh-cn'
  if (s.includes('繁') || s.includes('hant') || s === 'zh-tw' || s === 'zh-hant' || s === 'chi_hant') return 'zh-tw'
  if (s.includes('日') || s === 'ja' || s === 'jp' || s === 'jpn' || s === 'ja-jp') return 'ja'
  if (s.includes('韩') || s === 'ko' || s === 'kr' || s === 'ko_kr' || s === 'ko-kr') return 'ko'
  return 'other'
}

/** 从同源作品的全部语言版本里列出每个版本的标签（去重） */
export function editionLabels(works: WorkItem[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const w of works) {
    for (const l of w.languageEditions ?? []) {
      const text = l.label || l.lang
      if (!text || seen.has(text)) continue
      seen.add(text)
      out.push(text)
    }
  }
  return out
}
