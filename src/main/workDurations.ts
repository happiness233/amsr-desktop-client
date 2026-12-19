import { app } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { TrackGroup, WorkDuration } from '../shared/types'
import { listTracks } from './api'

/**
 * 作品总时长缓存。作品列表接口不返回时长，只有音轨接口才有；
 * 卡片需要时异步拉取一次，结果持久化到 userData/durations.json，
 * 之后所有列表页直接读缓存，避免重复请求。
 */
type DurationMap = Record<string, WorkDuration>

const MAX_CONCURRENCY = 3

function cacheFile(): string {
  return join(app.getPath('userData'), 'durations.json')
}

function readAll(): DurationMap {
  try {
    const file = cacheFile()
    if (!existsSync(file)) return {}
    const data: unknown = JSON.parse(readFileSync(file, 'utf-8'))
    return data && typeof data === 'object' && !Array.isArray(data)
      ? (data as DurationMap)
      : {}
  } catch {
    return {}
  }
}

function writeAll(data: DurationMap): void {
  try {
    writeFileSync(cacheFile(), JSON.stringify(data), 'utf-8')
  } catch {
    // 缓存写入失败不影响使用
  }
}

/**
 * 从不同分组里挑一个代表分组并累加其时长。
 * 分组通常是同一批音轨的不同版本（如 日语MP3 / 日语WAV / 简体中文MP3），
 * 全部累加会重复计算，所以只取音轨数最多的一个分组。
 */
function sumRepresentativeGroup(groups: TrackGroup[]): { total: number; tracks: number } {
  let best: TrackGroup | null = null
  for (const group of groups ?? []) {
    if (!best || (group.tracks?.length ?? 0) > (best.tracks?.length ?? 0)) best = group
  }
  if (!best) return { total: 0, tracks: 0 }
  let total = 0
  let tracks = 0
  for (const track of best.tracks ?? []) {
    const d = Number(track.duration ?? 0)
    if (Number.isFinite(d) && d > 0) {
      total += d
      tracks += 1
    }
  }
  return { total, tracks }
}

/** 批量读取已缓存的时长（卡片首屏用） */
export function getCachedDurations(ids: string[]): Record<string, WorkDuration> {
  const all = readAll()
  const out: Record<string, WorkDuration> = {}
  for (const id of ids) {
    const key = String(id ?? '').trim()
    const entry = key ? all[key] : undefined
    // 旧缓存（v 缺失）是累加所有分组的错误值，忽略让它重新计算
    if (entry && entry.v === 2 && entry.total > 0) out[key] = entry
  }
  return out
}

/** 从已有音轨数据顺带写入缓存（打开作品详情时命中，卡片就不用再请求） */
export function saveDurationFromGroups(workId: string, groups: TrackGroup[]): void {
  const id = String(workId ?? '').trim()
  if (!id || !Array.isArray(groups)) return
  const { total, tracks } = sumRepresentativeGroup(groups)
  if (tracks === 0) return
  const all = readAll()
  all[id] = { total: Math.round(total), tracks, updatedAt: Date.now(), v: 2 }
  writeAll(all)
}

interface QueueItem {
  id: string
  resolve: (value: WorkDuration | null) => void
}

const queue: QueueItem[] = []
const waiters = new Map<string, Array<(value: WorkDuration | null) => void>>()
let running = 0

async function pump(): Promise<void> {
  while (running < MAX_CONCURRENCY && queue.length > 0) {
    const item = queue.shift()
    if (!item) break
    running += 1
    void (async () => {
      let result: WorkDuration | null = null
      try {
        const res = await listTracks(item.id)
        if (res.ok && res.data) {
          const { total, tracks } = sumRepresentativeGroup(res.data.groups ?? [])
          if (tracks > 0) {
            result = { total: Math.round(total), tracks, updatedAt: Date.now(), v: 2 }
            const all = readAll()
            all[item.id] = result
            writeAll(all)
          }
        }
      } catch {
        result = null
      } finally {
        running -= 1
        item.resolve(result)
        const list = waiters.get(item.id)
        if (list) {
          waiters.delete(item.id)
          for (const cb of list) cb(result)
        }
        void pump()
      }
    })()
  }
}

/** 拉取单个作品的总时长；并发受限、同 id 去重，失败不写缓存以便下次重试 */
export function fetchWorkDuration(workId: string): Promise<WorkDuration | null> {
  const id = String(workId ?? '').trim()
  if (!id) return Promise.resolve(null)
  const cached = readAll()[id]
  if (cached && cached.v === 2 && cached.total > 0) return Promise.resolve(cached)
  if (waiters.has(id)) {
    return new Promise((resolve) => waiters.get(id)?.push(resolve))
  }
  return new Promise((resolve) => {
    waiters.set(id, [])
    queue.push({ id, resolve })
    void pump()
  })
}
