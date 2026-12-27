import { reactive, ref } from 'vue'
import type { WorkItem } from '../../../shared/types'
import { setFavoriteRating } from './useWorkNotes'

export interface BatchFavoriteResult {
  ok: boolean
  added: number
  failed: number
  message: string
}

export interface BatchRemoveResult {
  ok: boolean
  removed: number
  failed: number
  message: string
}

/**
 * 作品列表的「单选 / 多选 → 加入我的收藏」状态与逻辑。
 * 选择只针对当前页作品，切换排序、筛选或翻页时由调用方 clear()。
 */
export function useWorkSelection() {
  const selectMode = ref(false)
  const selectedIds = ref<string[]>([])
  const busy = ref(false)
  const progress = reactive({ done: 0, total: 0 })

  function keyOf(w: WorkItem): string {
    return w.id || w.rj || w.title
  }

  function isSelected(w: WorkItem): boolean {
    return selectedIds.value.includes(keyOf(w))
  }

  function toggle(w: WorkItem): void {
    const k = keyOf(w)
    const i = selectedIds.value.indexOf(k)
    if (i >= 0) selectedIds.value.splice(i, 1)
    else selectedIds.value.push(k)
  }

  function clear(): void {
    selectedIds.value = []
  }

  function selectAll(works: WorkItem[]): void {
    for (const w of works) {
      const k = keyOf(w)
      if (k && !selectedIds.value.includes(k)) selectedIds.value.push(k)
    }
  }

  function allSelected(works: WorkItem[]): boolean {
    return works.length > 0 && works.every((w) => selectedIds.value.includes(keyOf(w)))
  }

  function toggleSelectAll(works: WorkItem[]): void {
    if (allSelected(works)) clear()
    else selectAll(works)
  }

  function exit(): void {
    selectMode.value = false
    clear()
  }

  function toggleMode(): void {
    if (selectMode.value) exit()
    else {
      clear()
      selectMode.value = true
    }
  }

  /** 把当前已选作品逐个加入收藏（rating=5），支持单选与多选 */
  async function addToFavorites(works: WorkItem[]): Promise<BatchFavoriteResult> {
    const targets = works.filter((w) => selectedIds.value.includes(keyOf(w)))
    if (targets.length === 0) {
      return { ok: false, added: 0, failed: 0, message: '请先选择作品' }
    }
    busy.value = true
    progress.total = targets.length
    progress.done = 0
    let added = 0
    let failed = 0
    for (const w of targets) {
      try {
        if (!w.id) {
          failed++
        } else {
          const res = await window.api.favorites.set(w.id, 5)
          if (res.ok) {
            added++
            setFavoriteRating(w.id, 5)
          } else failed++
        }
      } catch {
        failed++
      }
      progress.done++
    }
    busy.value = false
    if (added > 0) clear()
    const message =
      failed === 0
        ? `已加入我的收藏 ${added} 部`
        : added > 0
          ? `已加入我的收藏 ${added} 部，${failed} 部失败`
          : `加入收藏失败（${failed} 部）`
    return { ok: failed === 0 && added > 0, added, failed, message }
  }

  /** 把当前已选作品逐个取消收藏（rating = null），支持单选与多选 */
  async function removeFromFavorites(works: WorkItem[]): Promise<BatchRemoveResult> {
    const targets = works.filter((w) => selectedIds.value.includes(keyOf(w)))
    if (targets.length === 0) {
      return { ok: false, removed: 0, failed: 0, message: '请先选择作品' }
    }
    busy.value = true
    progress.total = targets.length
    progress.done = 0
    let removed = 0
    let failed = 0
    for (const w of targets) {
      try {
        if (!w.id) {
          failed++
        } else {
          const res = await window.api.favorites.set(w.id, null)
          if (res.ok) {
            removed++
            setFavoriteRating(w.id, null)
          } else failed++
        }
      } catch {
        failed++
      }
      progress.done++
    }
    busy.value = false
    if (removed > 0) clear()
    const message =
      failed === 0
        ? `已取消收藏 ${removed} 部`
        : removed > 0
          ? `已取消收藏 ${removed} 部，${failed} 部失败`
          : `取消收藏失败（${failed} 部）`
    return { ok: failed === 0 && removed > 0, removed, failed, message }
  }

  /** 把已选作品批量加入 / 移出多个播放列表 */
  async function batchPlaylist(
    playlistIds: string[],
    works: WorkItem[],
    add: boolean
  ): Promise<{ ok: boolean; done: number; failed: number; message: string }> {
    const targets = works.filter((w) => selectedIds.value.includes(keyOf(w)) && w.id)
    const ids = playlistIds.filter(Boolean)
    if (targets.length === 0) return { ok: false, done: 0, failed: 0, message: '请先选择作品' }
    if (ids.length === 0) return { ok: false, done: 0, failed: 0, message: '请选择播放列表' }
    busy.value = true
    progress.total = ids.length
    progress.done = 0
    let done = 0
    let failed = 0
    for (const pid of ids) {
      try {
        const res = add
          ? await window.api.playlist.addWorks(pid, targets.map((w) => w.id))
          : await window.api.playlist.removeWorks(pid, targets.map((w) => w.id))
        if (res.ok) done++
        else failed++
      } catch {
        failed++
      }
      progress.done++
    }
    busy.value = false
    if (done > 0) clear()
    const verb = add ? '加入' : '移出'
    const message =
      failed === 0
        ? `已将 ${targets.length} 部作品${verb} ${done} 个播放列表`
        : done > 0
          ? `已将 ${targets.length} 部作品${verb} ${done} 个播放列表，${failed} 个失败`
          : `${verb}播放列表失败（${failed} 个）`
    return { ok: failed === 0 && done > 0, done, failed, message }
  }

  return {
    selectMode,
    selectedIds,
    busy,
    progress,
    keyOf,
    isSelected,
    toggle,
    clear,
    selectAll,
    allSelected,
    toggleSelectAll,
    exit,
    toggleMode,
    addToFavorites,
    removeFromFavorites,
    batchPlaylist
  }
}
