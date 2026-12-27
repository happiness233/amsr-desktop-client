import type { SameEditionMatch, WorkItem } from '../shared/types'
import { listFavorites, listPlaylistWorks, listPlaylists } from './api'

/**
 * 同源作品识别：直接利用网站返回的 language_editions[].edition_id,
 * 精确匹配同一作品的不同语言版本（简体 / 繁体 / 日文等），不依赖封面或标题猜测。
 */

interface IndexEntry {
  work: WorkItem
  inFavorites: boolean
  playlistNames: string[]
}

interface EditionIndex {
  at: number
  entries: Map<string, IndexEntry>
  byEdition: Map<number, string[]>
  byWorkno: Map<string, string[]>
}

const TTL_MS = 10 * 60 * 1000
const MAX_PAGES = 100
const PAGE_SIZE = 48
const CONCURRENCY = 3

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** 站点对高频请求会返回 429，退避重试以免索引构建半途失败 */
async function retryOn429<T extends { ok: boolean; message: string }>(
  fn: () => Promise<T>,
  attempts = 3
): Promise<T> {
  for (let i = 0; i < attempts; i++) {
    const res = await fn()
    if (res.ok || !res.message.includes('429') || i === attempts - 1) return res
    await sleep(1000 * (i + 1))
  }
  return { ok: false, message: '请求失败' } as T
}

let cache: EditionIndex | null = null
let building: Promise<EditionIndex> | null = null
let generation = 0

/** 收藏或播放列表变动后调用，让下次详情页检查读取最新数据 */
export function invalidateSameEditionCache(): void {
  cache = null
  generation++
  // 构建期间发生变更时，旧构建结果不能写入缓存，也不能被后续 force 请求复用
  building = null
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const result = new Array<R>(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++
      result[i] = await fn(items[i])
    }
  })
  await Promise.all(workers)
  return result
}

async function collectFavoriteWorks(): Promise<WorkItem[]> {
  const works = new Map<string, WorkItem>()
  let collected = 0
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await retryOn429(() => listFavorites({ page, pageSize: PAGE_SIZE }))
    if (!res.ok || !res.data || res.data.works.length === 0) break
    for (const w of res.data.works) {
      if (w.id && !works.has(w.id)) works.set(w.id, w)
    }
    collected += res.data.works.length
    if (collected >= res.data.totalCount || res.data.works.length < PAGE_SIZE) break
  }
  return [...works.values()]
}

async function collectPlaylistWorks(): Promise<{ name: string; works: WorkItem[] }[]> {
  const res = await retryOn429(() => listPlaylists())
  if (!res.ok || !res.data) return []
  const playlists = res.data.playlists.filter(
    (p) => p.worksCount > 0 && !p.name.startsWith('__SYS_PLAYLIST')
  )
  return mapWithConcurrency(playlists, CONCURRENCY, async (pl) => {
    const works = new Map<string, WorkItem>()
    let collected = 0
    for (let page = 1; page <= MAX_PAGES; page++) {
      const r = await retryOn429(() => listPlaylistWorks(pl.id, { page, pageSize: PAGE_SIZE }))
      if (!r.ok || !r.data || r.data.works.length === 0) break
      for (const w of r.data.works) {
        if (w.id && !works.has(w.id)) works.set(w.id, w)
      }
      collected += r.data.works.length
      if (collected >= r.data.totalCount || r.data.works.length < PAGE_SIZE) break
    }
    return { name: pl.name, works: [...works.values()] }
  })
}

async function buildIndex(force: boolean): Promise<EditionIndex> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache
  if (building) return building
  const myGeneration = generation
  const task = (async () => {
    const [favorites, playlists] = await Promise.all([
      collectFavoriteWorks(),
      collectPlaylistWorks()
    ])
    const entries = new Map<string, IndexEntry>()
    const byEdition = new Map<number, string[]>()
    const byWorkno = new Map<string, string[]>()

    const add = (work: WorkItem) => {
      if (!work.id) return
      let entry = entries.get(work.id)
      if (!entry) {
        entry = { work, inFavorites: false, playlistNames: [] }
        entries.set(work.id, entry)
        const editions = new Set<number>()
        const worknos = new Set<string>()
        for (const l of work.languageEditions) {
          if (l.editionId > 0) editions.add(l.editionId)
          if (l.workno) worknos.add(l.workno.toUpperCase())
        }
        for (const e of editions) {
          const list = byEdition.get(e) ?? []
          list.push(work.id)
          byEdition.set(e, list)
        }
        for (const wno of worknos) {
          const list = byWorkno.get(wno) ?? []
          list.push(work.id)
          byWorkno.set(wno, list)
        }
      }
      return entry
    }

    for (const w of favorites) {
      const entry = add(w)
      if (entry) entry.inFavorites = true
    }
    for (const pl of playlists) {
      for (const w of pl.works) {
        const entry = add(w)
        if (entry && !entry.playlistNames.includes(pl.name)) entry.playlistNames.push(pl.name)
      }
    }

    const next: EditionIndex = { at: Date.now(), entries, byEdition, byWorkno }
    // 构建期间若发生变更，旧结果作废，不写缓存
    if (myGeneration === generation) cache = next
    return next
  })()
  building = task
  try {
    return await task
  } finally {
    if (building === task) building = null
  }
}

/** 从作品自身标题或自身 RJ 对应的语言标签推断版本名，如「简体」「繁体」「日文」 */
function editionLabel(work: WorkItem): string {
  const t = work.title || ''
  if (/【简体|【簡体/.test(t)) return '简体'
  if (/【繁体|【繁體/.test(t)) return '繁体'
  if (/【日本語版】|【日文版】/.test(t)) return '日文'
  // language_editions 列出的是全部语言版本，不能遍历取第一条；只取与自身 RJ 对应的那一项
  const rj = (work.rj || '').toUpperCase()
  const own = work.languageEditions.find((l) => l.workno && l.workno.toUpperCase() === rj)
  if (own) {
    const s = `${own.lang} ${own.label}`.toLowerCase()
    if (s.includes('hans') || own.label.includes('简') || own.label.includes('簡')) return '简体'
    if (s.includes('hant') || own.label.includes('繁')) return '繁体'
    if (s.includes('jpn') || own.label.includes('日')) return '日文'
  }
  return ''
}

/**
 * 查找收藏或播放列表中与当前作品同源的其他语言版本。
 * 命中条件：共享 edition_id 或共享 language_editions 中的任一 workno。
 */
export async function findSameEditionWorks(
  current: WorkItem,
  force = false
): Promise<SameEditionMatch[]> {
  const editionIds = new Set<number>()
  const worknos = new Set<string>()
  for (const l of current.languageEditions) {
    if (l.editionId > 0) editionIds.add(l.editionId)
    if (l.workno) worknos.add(l.workno.toUpperCase())
  }
  if (editionIds.size === 0 && worknos.size === 0) return []

  const index = await buildIndex(force)
  const ids = new Set<string>()
  for (const e of editionIds) {
    for (const id of index.byEdition.get(e) ?? []) ids.add(id)
  }
  for (const wno of worknos) {
    for (const id of index.byWorkno.get(wno) ?? []) ids.add(id)
  }
  ids.delete(current.id)

  const matches: SameEditionMatch[] = []
  for (const id of ids) {
    const entry = index.entries.get(id)
    if (!entry) continue
    if (entry.work.rj && entry.work.rj.toUpperCase() === current.rj?.toUpperCase()) continue
    matches.push({
      work: entry.work,
      edition: editionLabel(entry.work),
      inFavorites: entry.inFavorites,
      playlistNames: entry.playlistNames
    })
  }
  matches.sort((a, b) => {
    if (a.inFavorites !== b.inFavorites) return a.inFavorites ? -1 : 1
    return b.playlistNames.length - a.playlistNames.length
  })
  return matches.slice(0, 8)
}
