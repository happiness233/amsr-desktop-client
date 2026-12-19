import { reactive } from 'vue'
import { formatTime } from '../utils/format'

/**
 * 作品总时长：模块级共享缓存，所有列表页复用。
 * 卡片进入视口时才请求，先读本地缓存，缺失则异步拉取音轨并累加。
 * 拉取失败不再永久拉黑，而是按退避时间重试，换页/刷新后也能补上。
 */
const totals = reactive<Record<string, number>>({})
const pending = new Set<string>()
/** 失败次数，用于退避 */
const failCount = new Map<string, number>()
/** 失败后允许重试的时间戳（毫秒） */
const retryAt = new Map<string, number>()
const BASE_RETRY_MS = 30_000
const MAX_RETRY_MS = 15 * 60_000

export function useWorkDurations() {
  /** 确保某作品的时长已加载（可重复调用，不会重复请求） */
  async function ensure(id: string): Promise<void> {
    const key = String(id ?? '').trim()
    if (!key || totals[key] || pending.has(key)) return
    // 每次进入视口都先读本地缓存：即使之前拉取失败处于退避期，播放后新写入的缓存也要能立刻显示
    try {
      const cached = await window.api.durations.get([key])
      const entry = cached[key]
      if (entry && entry.total > 0) {
        totals[key] = entry.total
        failCount.delete(key)
        retryAt.delete(key)
        return
      }
    } catch {
      // 读缓存失败则继续走拉取逻辑
    }
    const retry = retryAt.get(key)
    if (retry && retry > Date.now()) return
    pending.add(key)
    try {
      const fetched = await window.api.durations.fetch(key)
      if (fetched && fetched.total > 0) {
        totals[key] = fetched.total
        failCount.delete(key)
        retryAt.delete(key)
      } else {
        markFailed(key)
      }
    } catch {
      markFailed(key)
    } finally {
      pending.delete(key)
    }
  }

  function markFailed(key: string): void {
    const n = (failCount.get(key) ?? 0) + 1
    failCount.set(key, n)
    const delay = Math.min(BASE_RETRY_MS * 2 ** (n - 1), MAX_RETRY_MS)
    retryAt.set(key, Date.now() + delay)
  }

  /** 已缓存的时长文本，未加载返回空串 */
  function text(id: string): string {
    const total = totals[String(id ?? '').trim()]
    if (!total || total <= 0) return ''
    return `总长 ${formatTime(total)}`
  }

  return { totals, ensure, text }
}
