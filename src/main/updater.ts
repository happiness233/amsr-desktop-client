import { app, BrowserWindow, ipcMain } from 'electron'
import { autoUpdater, type UpdateInfo } from 'electron-updater'
import type { UpdaterStatus } from '../shared/types'
import { readConfig } from './config'
import { getUiState, setUiState } from './uiState'

const status: UpdaterStatus = {
  checking: false,
  available: false,
  version: null,
  downloading: false,
  progress: 0,
  downloaded: false,
  upToDate: false,
  error: '',
  currentVersion: app.getVersion(),
  releaseNotes: ''
}

let getWindow: () => BrowserWindow | null = () => null

function pushStatus(): void {
  getWindow()?.webContents.send('updater:status', { ...status })
}

function setStatus(patch: Partial<UpdaterStatus>): void {
  Object.assign(status, patch)
  pushStatus()
}

function feedUrl(): string {
  return (
    readConfig().updateUrl ||
    'https://github.com/happiness233/amsr-desktop-client/releases/latest/download/'
  ).trim()
}

/**
 * 接入 electron-updater：侧边栏可手动检查 / 下载 / 安装；
 * 打包后启动 10 秒自动检查一次，之后每 6 小时检查一次。
 */
export function setupUpdater(windowGetter: () => BrowserWindow | null): void {
  getWindow = windowGetter
  status.currentVersion = app.getVersion()

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false

  ipcMain.handle('updater:status', () => ({ ...status }))
  ipcMain.handle('updater:check', () => checkForUpdate())
  ipcMain.handle('updater:download', () => downloadUpdate())
  ipcMain.handle('updater:install', () => {
    if (!status.downloaded) return
    const version = status.version || app.getVersion()
    setUiState('updateLogVersion', version)
    setUiState('updateLogNotes', status.releaseNotes)
    autoUpdater.quitAndInstall(false, true)
  })
  ipcMain.handle('updater:skip', (_event, version: string) => {
    if (typeof version === 'string' && version.trim()) {
      setUiState('skippedVersion', version.trim())
    }
    setStatus({
      available: false,
      downloaded: false,
      version: null,
      progress: 0,
      upToDate: true,
      error: '',
      releaseNotes: ''
    })
  })

  autoUpdater.on('checking-for-update', () => {
    setStatus({ checking: true, error: '', upToDate: false })
  })
  autoUpdater.on('update-available', (info: UpdateInfo) => {
    const notes = typeof info.releaseNotes === 'string' ? info.releaseNotes : ''
    const skipped = getUiState('skippedVersion')
    if (typeof skipped === 'string' && skipped === info.version) {
      setStatus({
        available: false,
        version: null,
        downloaded: false,
        progress: 0,
        upToDate: true,
        error: '',
        releaseNotes: ''
      })
      return
    }
    setStatus({
      available: true,
      version: info.version,
      upToDate: false,
      error: '',
      releaseNotes: notes
    })
  })
  autoUpdater.on('update-not-available', () => {
    setStatus({
      available: false,
      version: null,
      downloaded: false,
      progress: 0,
      upToDate: true,
      error: ''
    })
  })
  autoUpdater.on('download-progress', (p: { percent: number }) => {
    setStatus({ downloading: true, progress: Math.round(p.percent) })
  })
  autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
    setStatus({
      downloading: false,
      downloaded: true,
      progress: 100,
      available: true,
      version: info.version,
      releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : status.releaseNotes
    })
  })
  autoUpdater.on('error', (err: Error) => {
    setStatus({
      checking: false,
      downloading: false,
      upToDate: false,
      error: err?.message || String(err)
    })
  })

  if (!app.isPackaged) return

  setTimeout(() => {
    void checkForUpdate()
  }, 10_000)
  setInterval(() => {
    void checkForUpdate()
  }, 6 * 3600 * 1000)
}

/** 检查更新：从配置里读取更新源，可随时改地址后重试 */
export async function checkForUpdate(): Promise<UpdaterStatus> {
  if (!app.isPackaged) {
    setStatus({ error: '', checking: false })
    return { ...status }
  }
  if (status.checking || status.downloading) return { ...status }

  const url = feedUrl()
  if (!/^https?:\/\//i.test(url)) {
    setStatus({ error: '更新地址需以 http:// 或 https:// 开头' })
    return { ...status }
  }

  setStatus({
    checking: true,
    error: '',
    upToDate: false,
    available: false,
    version: null,
    downloaded: false,
    progress: 0,
    releaseNotes: ''
  })
  try {
    autoUpdater.setFeedURL({ provider: 'generic', url })
    await autoUpdater.checkForUpdates()
  } catch (e) {
    setStatus({ error: e instanceof Error ? e.message : String(e) })
  } finally {
    setStatus({ checking: false })
  }
  return { ...status }
}

/** 下载更新：检查发现新版本后由用户点击触发 */
export async function downloadUpdate(): Promise<UpdaterStatus> {
  if (!app.isPackaged || !status.available || status.downloaded || status.downloading) {
    return { ...status }
  }
  setStatus({ downloading: true, progress: 0, error: '' })
  try {
    await autoUpdater.downloadUpdate()
  } catch (e) {
    setStatus({
      downloading: false,
      error: e instanceof Error ? e.message : String(e)
    })
  }
  return { ...status }
}
