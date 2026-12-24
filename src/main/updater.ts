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
/** 本次检查是否由用户手动触发：手动时忽略跳过标记，保证总能看到并更新 */
let manualCheck = false
/** 下载看门狗：长时间没有进度事件时结束卡死状态并给出可重试提示 */
let lastProgressAt = 0
let downloadWatchdog: NodeJS.Timeout | undefined
let downloadStarted = false

function stopDownloadWatchdog(): void {
  if (downloadWatchdog) {
    clearInterval(downloadWatchdog)
    downloadWatchdog = undefined
  }
  downloadStarted = false
}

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
  ipcMain.handle('updater:check', () => checkForUpdate(true))
  ipcMain.handle('updater:download', () => downloadUpdate())
  ipcMain.handle('updater:install', () => {
    if (!status.downloaded) return
    const version = status.version || app.getVersion()
    setUiState('updateLogVersion', version)
    setUiState('updateLogNotes', status.releaseNotes)
    autoUpdater.quitAndInstall(false, true)
  })
  ipcMain.handle('updater:skip', (_event, version: string) => {
    const v = typeof version === 'string' ? version.trim() : ''
    let count = 0
    let marked = false
    if (v) {
      // 第一次点跳过只关闭弹窗，不标记；第二次点才真正跳过该版本
      const skipped = getUiState('skippedVersion')
      if (skipped === v) {
        marked = true
      } else {
        const attempt = getUiState('skipAttempt')
        const same =
          attempt && typeof attempt === 'object' && (attempt as { version?: string }).version === v
        count = same ? Number((attempt as { count?: number }).count) + 1 : 1
        setUiState('skipAttempt', { version: v, count })
        if (count >= 2) {
          setUiState('skippedVersion', v)
          marked = true
        }
      }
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
    // 真正标记后清空状态机，保证下次检查更新仍能识别到新版本（用户可再次点更新）
    return { marked, count }
  })

  autoUpdater.on('checking-for-update', () => {
    setStatus({ checking: true, error: '', upToDate: false })
  })
  autoUpdater.on('update-available', (info: UpdateInfo) => {
    const notes = typeof info.releaseNotes === 'string' ? info.releaseNotes : ''
    const skipped = getUiState('skippedVersion')
    // 手动检查永远展示；仅自动检查时尊重"跳过标记"
    if (!manualCheck && typeof skipped === 'string' && skipped === info.version) {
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
    lastProgressAt = Date.now()
    setStatus({ downloading: true, progress: Math.round(p.percent), error: '' })
  })
  autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
    stopDownloadWatchdog()
    setStatus({
      downloading: false,
      downloaded: true,
      progress: 100,
      available: true,
      version: info.version,
      releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : status.releaseNotes,
      error: ''
    })
  })
  autoUpdater.on('error', (err: Error) => {
    stopDownloadWatchdog()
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

/** 检查更新：从配置里读取更新源，可随时改地址后重试。manual=true 表示用户主动检查 */
export async function checkForUpdate(manual = false): Promise<UpdaterStatus> {
  manualCheck = manual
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
export function downloadUpdate(): UpdaterStatus {
  if (
    !app.isPackaged ||
    !status.available ||
    status.downloaded ||
    status.downloading ||
    downloadStarted
  ) {
    return { ...status }
  }
  downloadStarted = true
  lastProgressAt = Date.now()
  setStatus({ downloading: true, progress: 0, error: '' })
  downloadWatchdog = setInterval(() => {
    if (Date.now() - lastProgressAt < 25_000) return
    stopDownloadWatchdog()
    setStatus({
      downloading: false,
      error: '下载长时间无进度，请检查网络或代理节点后重试'
    })
  }, 5000)
  // 不 await 整个下载：进度由 download-progress 事件持续推送。
  // 若在这里 await，IPC 会挂起直到下载完成，首次点击时渲染进程拿不到 downloading 状态，
  // 下载条要等用户再点一次才出现。触发后立即返回当前状态，UI 立刻显示下载条。
  void autoUpdater.downloadUpdate().catch((e: unknown) => {
    stopDownloadWatchdog()
    setStatus({
      downloading: false,
      error: e instanceof Error ? e.message : String(e)
    })
  })
  return { ...status }
}
