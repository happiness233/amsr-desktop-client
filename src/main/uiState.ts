import { app, ipcMain } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

/**
 * 界面状态（当前页面、发现页页码、收藏排序等）持久化到 userData/ui-state.json。
 * 由渲染进程同步读取、即时写盘，保证正常退出或异常关闭后都能恢复。
 */
function stateFile(): string {
  return join(app.getPath('userData'), 'ui-state.json')
}

function readAll(): Record<string, unknown> {
  try {
    const file = stateFile()
    if (!existsSync(file)) return {}
    const data: unknown = JSON.parse(readFileSync(file, 'utf-8'))
    return data && typeof data === 'object' && !Array.isArray(data)
      ? (data as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

function writeAll(data: Record<string, unknown>): void {
  try {
    writeFileSync(stateFile(), JSON.stringify(data), 'utf-8')
  } catch {
    // 写入失败不影响使用
  }
}

export function getUiState(key: string): unknown {
  return readAll()[key] ?? null
}

export function setUiState(key: string, value: unknown): void {
  const data = readAll()
  if (value == null) delete data[key]
  else data[key] = value
  writeAll(data)
}

export function getAllUiState(): Record<string, unknown> {
  return readAll()
}

export function importUiState(data: Record<string, unknown>): void {
  writeAll(data && typeof data === 'object' && !Array.isArray(data) ? data : {})
}

export function registerUiStateIpc(): void {
  ipcMain.on('ui:get-state', (event, key: string) => {
    try {
      event.returnValue = getUiState(String(key ?? ''))
    } catch {
      event.returnValue = null
    }
  })
  ipcMain.on('ui:set-state', (_event, key: string, value: unknown) => {
    setUiState(String(key ?? ''), value)
  })
}
