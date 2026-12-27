import { ref } from 'vue'
import type { WorkNote } from '../../../shared/types'

const KEY = 'workNotes'
export const NOTES_CHANGED_EVENT = 'happiear:notes-changed'

export type WorkNotesMap = Record<string, WorkNote>

export function getWorkNotes(): WorkNotesMap {
  try {
    const raw = window.api.ui.getState<WorkNotesMap>(KEY)
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  } catch {
    return {}
  }
}

export function saveWorkNotes(map: WorkNotesMap): void {
  try {
    window.api.ui.setState(KEY, Object.keys(map).length > 0 ? map : null)
    window.dispatchEvent(new Event(NOTES_CHANGED_EVENT))
  } catch {
    // 忽略
  }
}

/** 收藏 / 取消收藏后同步本机记录的个人评分（null 表示取消） */
export function setFavoriteRating(id: string, rating: number | null): void {
  if (!id) return
  const map = getWorkNotes()
  const prev = map[id] ?? { text: '', rating: null, updatedAt: 0 }
  if (rating == null) {
    if (!prev.text) {
      delete map[id]
    } else {
      prev.rating = null
      prev.updatedAt = Date.now()
      map[id] = prev
    }
  } else {
    map[id] = { text: prev.text, rating, updatedAt: Date.now() }
  }
  saveWorkNotes(map)
}

export function getFavoriteRating(id: string): number | null {
  const r = getWorkNotes()[id]?.rating
  return typeof r === 'number' && r > 0 ? r : null
}

export function useWorkNotes() {
  const notes = ref<WorkNotesMap>(getWorkNotes())

  function load(): void {
    notes.value = getWorkNotes()
  }

  function save(id: string, patch: Partial<WorkNote>): void {
    if (!id) return
    const map = getWorkNotes()
    const prev = map[id] ?? { text: '', rating: null, updatedAt: 0 }
    map[id] = {
      text: patch.text !== undefined ? patch.text : prev.text,
      rating: patch.rating !== undefined ? patch.rating : prev.rating,
      updatedAt: Date.now()
    }
    saveWorkNotes(map)
    load()
  }

  function remove(id: string): void {
    const map = getWorkNotes()
    delete map[id]
    saveWorkNotes(map)
    load()
  }

  return { notes, load, save, remove }
}
