import { dialog } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { basename } from 'path'
import type { AppConfig, HistoryItem, PlaylistItem, Result } from '../shared/types'
import { readConfig, saveConfig } from './config'
import { listHistory, replaceHistory } from './history'
import { listPlaylists } from './api'
import { getAllUiState, importUiState } from './uiState'
import { readAliases, writeAliases } from './playlistAliases'

interface BackupFile {
  app: 'HappiEar'
  schema: 1
  exportedAt: string
  config: AppConfig
  uiState: Record<string, unknown>
  history: HistoryItem[]
  /** 网站播放列表快照，仅作参考；实际列表保存在服务端 */
  playlists: PlaylistItem[]
  /** 声优→歌单手动绑定映射，随备份同步 */
  playlistAliases?: Record<string, string[]>
}

/** 导出本机配置、界面状态、历史与收藏备注到 JSON 文件 */
export async function exportBackup(): Promise<Result> {
  const stamp = new Date().toISOString().replace(/[:]/g, '-').slice(0, 19)
  const res = await dialog.showSaveDialog({
    title: '导出 HappiEar 备份',
    defaultPath: `HappiEar-backup-${stamp}.json`,
    filters: [{ name: 'JSON 备份', extensions: ['json'] }]
  })
  if (res.canceled || !res.filePath) return { ok: false, message: '已取消导出' }
  try {
    const playlistsRes = await listPlaylists()
    const data: BackupFile = {
      app: 'HappiEar',
      schema: 1,
      exportedAt: new Date().toISOString(),
      config: readConfig(),
      uiState: getAllUiState(),
      history: listHistory().data ?? [],
      playlists: playlistsRes.data?.playlists ?? [],
      playlistAliases: readAliases()
    }
    writeFileSync(res.filePath, JSON.stringify(data, null, 2), 'utf-8')
    return { ok: true, message: `已导出到 ${basename(res.filePath)}` }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  }
}

/** 从 JSON 文件恢复本机配置与界面状态 */
export async function importBackup(): Promise<Result> {
  const res = await dialog.showOpenDialog({
    title: '导入 HappiEar 备份',
    properties: ['openFile'],
    filters: [{ name: 'JSON 备份', extensions: ['json'] }]
  })
  if (res.canceled || res.filePaths.length === 0) return { ok: false, message: '已取消导入' }
  const file = res.filePaths[0]
  if (!file || !existsSync(file)) return { ok: false, message: '备份文件不存在' }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf-8')) as Partial<BackupFile>
    if (raw.app !== 'HappiEar' || raw.schema !== 1) {
      return { ok: false, message: '不是有效的 HappiEar 备份文件' }
    }
    if (raw.config && typeof raw.config === 'object') {
      saveConfig(raw.config as Partial<AppConfig>)
    }
    if (raw.uiState && typeof raw.uiState === 'object' && !Array.isArray(raw.uiState)) {
      importUiState(raw.uiState)
    }
    if (Array.isArray(raw.history)) replaceHistory(raw.history)
    // 别名随备份同步：无该字段时清空旧映射，避免导入后残留上一账号的绑定
    writeAliases(raw.playlistAliases && typeof raw.playlistAliases === 'object' ? raw.playlistAliases : {})
    return { ok: true, message: '备份已导入，建议重启程序使配置生效' }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  }
}
