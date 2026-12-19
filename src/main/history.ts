import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { HistoryItem, HistoryResult } from '../shared/types'

const MAX_ITEMS = 60

function historyPath(): string {
  return join(app.getPath('userData'), 'history.json')
}

function readHistory(): HistoryItem[] {
  try {
    const file = historyPath()
    if (!existsSync(file)) return []
    const raw = JSON.parse(readFileSync(file, 'utf-8'))
    return Array.isArray(raw) ? (raw as HistoryItem[]) : []
  } catch {
    return []
  }
}

function writeHistory(items: HistoryItem[]): void {
  try {
    mkdirSync(app.getPath('userData'), { recursive: true })
    writeFileSync(historyPath(), JSON.stringify(items), 'utf-8')
  } catch {
    // 忽略写入失败
  }
}

export function listHistory(): HistoryResult {
  return { ok: true, message: '', data: readHistory() }
}

export function addHistory(item: HistoryItem): void {
  if (!item || !item.work || !item.work.id) return
  const items = readHistory().filter((x) => x.work.id !== item.work.id)
  items.unshift({
    work: item.work,
    playedAt: Number(item.playedAt) || Date.now(),
    trackTitle: typeof item.trackTitle === 'string' ? item.trackTitle : ''
  })
  writeHistory(items.slice(0, MAX_ITEMS))
}

export function clearHistory(): void {
  writeHistory([])
}

export function replaceHistory(items: HistoryItem[]): void {
  writeHistory(Array.isArray(items) ? items.slice(0, MAX_ITEMS) : [])
}
