import type { WorkItem } from '../../../shared/types'

/** 语言代码 → 界面展示文案（与服务端 language_editions 的 lang 字段对应） */
const LANG_TEXT: Record<string, string> = {
  JPN: '日语',
  CHI_HANS: '简体中文',
  CHI_HANT: '繁体中文',
  KO_KR: '韩语',
  ENG: '英语',
  FRE: '法语',
  GER: '德语',
  SPA: '西班牙语',
  ITA: '意大利语',
  POR: '葡萄牙语'
}

function langText(code: string): string {
  const key = (code || '').trim().toUpperCase()
  if (!key) return ''
  return LANG_TEXT[key] || code
}

/** 把服务端 label（如「簡体中文」「繁体中文」「日本語」）统一成界面简体文案 */
function normalizeEditionLabel(label: string, lang?: string): string {
  const fromCode = lang ? langText(lang) : ''
  if (fromCode) return fromCode
  const s = (label || '').trim()
  if (!s) return ''
  if (/简|hans/i.test(s)) return '简体中文'
  if (/繁|hant/i.test(s)) return '繁体中文'
  if (/日|jpn/i.test(s)) return '日语'
  if (/韩|ko/i.test(s)) return '韩语'
  return s
}

/**
 * 取作品自身的语言版本文案。
 * 优先级：自身语言代码（translation_info.lang / work_attributes）→ language_editions 按 RJ 精确匹配
 * → 单条 edition → 标题里的语言标识。找不到时返回空串，绝不拿第一个语言版本（往往是日语原版）乱猜。
 */
export function workEditionLabel(work: WorkItem | null | undefined): string {
  if (!work) return ''
  const list = work.languageEditions ?? []
  if (work.lang) {
    const code = work.lang.trim().toUpperCase()
    const hit = list.find((l) => (l.lang || '').toUpperCase() === code)
    return langText(code) || (hit ? normalizeEditionLabel(hit.label, hit.lang) : '')
  }
  const rj = (work.rj || '').toUpperCase()
  if (rj) {
    const hit = list.find((l) => (l.workno || '').toUpperCase() === rj)
    if (hit) return normalizeEditionLabel(hit.label, hit.lang)
  }
  if (list.length === 1) return normalizeEditionLabel(list[0].label, list[0].lang)
  const title = work.title || ''
  if (/简体中文|简中/.test(title)) return '简体中文'
  if (/繁體中文|繁体中文|繁中/.test(title)) return '繁体中文'
  return ''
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

/** 从同源作品的全部语言版本里列出每个版本的文案（去重，统一简体文案） */
export function editionLabels(works: WorkItem[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const w of works) {
    for (const l of w.languageEditions ?? []) {
      const text = normalizeEditionLabel(l.label, l.lang)
      if (!text || seen.has(text)) continue
      seen.add(text)
      out.push(text)
    }
  }
  return out
}
