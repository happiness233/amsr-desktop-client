import { app, BrowserWindow, ipcMain } from 'electron'
import { autoUpdater, CancellationToken, type UpdateInfo } from 'electron-updater'
import type { UpdaterStatus } from '../shared/types'
import { readConfig } from './config'
import { probeUpdaterRoute, refreshUpdaterProxy, type UpdaterRoute } from './http'
import { getUiState, setUiState } from './uiState'

const status: UpdaterStatus = {
  checking: false,
  available: false,
  version: null,
  downloading: false,
  progress: 0,
  transferred: 0,
  total: 0,
  speed: 0,
  stalled: false,
  downloaded: false,
  upToDate: false,
  error: '',
  currentVersion: app.getVersion(),
  releaseNotes: ''
}

let getWindow: () => BrowserWindow | null = () => null
/** 本次检查是否由用户手动触发：手动时忽略跳过标记，保证总能看到并更新 */
let manualCheck = false
/** 下载看门狗：长时间没有进度事件时切换线路重试，仍无进度则停下等待用户点重试 */
let lastProgressAt = 0
let downloadWatchdog: NodeJS.Timeout | undefined
let downloadStarted = false
let activeCancelToken: CancellationToken | null = null
let activeDownloadPromise: Promise<unknown> | null = null
let autoRetried = false
/** 主动取消/重建会话期间忽略旧请求抛出的错误，避免误报 */
let suppressError = false
/** 检查更新期间抑制底层 error 事件，由检查流程统一给出中文提示与回退 */
let suppressCheckError = false
/** 当前更新请求使用的路线：先直连，失败再走代理 */
let updaterRoute: UpdaterRoute = 'proxy'
/** 下载操作代次：取消/重试后旧操作自行退出，避免并发改写状态或临时文件 */
let gen = 0
/** 串行执行下载操作（取消旧流 → 切换线路 → 发起新下载） */
let opChain: Promise<void> = Promise.resolve()
let stallBusy = false

/** 无进度超过该时长视为下载停滞 */
const STALL_TIMEOUT = 8_000
const WATCHDOG_INTERVAL = 2_000

/** 把底层错误转成可展示的中文提示，不暴露底层错误码 / 英文信息 */
function friendlyError(e: unknown): string {
  const raw = e instanceof Error ? `${e.name} ${e.message}` : String(e ?? '')
  if (/cancell?ed/i.test(raw)) return '下载已取消'
  if (/timeout|timed out|ETIMEDOUT|ERR_TIMED_OUT|ERR_CONNECTION_TIMED_OUT/i.test(raw)) {
    return '连接更新服务器超时，请检查网络或代理后重试'
  }
  if (/checksum|sha512|sha256|ERR_CHECKSUM/i.test(raw)) return '更新包校验失败，请重试'
  if (/404|not found/i.test(raw)) return '更新源未找到对应文件，请检查更新地址'
  if (/5\d\d|server error/i.test(raw)) return '更新服务器暂时不可用，请稍后重试'
  if (/ERR_|net::|socket|ECONN|ENOTFOUND|EAI_AGAIN|fetch failed|network/i.test(raw)) {
    return '连接更新服务器失败，请检查网络或代理后重试'
  }
  return '更新失败，请检查网络或代理后重试'
}

function clearWatchdog(): void {
  if (downloadWatchdog) {
    clearInterval(downloadWatchdog)
    downloadWatchdog = undefined
  }
}

function enqueueOp(fn: () => Promise<void>): void {
  opChain = opChain.then(fn).catch(() => {
    // 忽略操作内部异常，状态由各步骤自行推送
  })
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * 结束当前下载并等待底层彻底收尾。
 * electron-updater 的 CancellationToken 只拒绝 Promise，不会中断 net.request；
 * 必须关闭会话连接让旧请求真正断开，并等旧 Promise 结束后再发起新下载，
 * 否则旧流会被当成错误清理（清空 pending 目录），把新下载的临时文件一起删掉，
 * 表现就是反复卡在同一个进度甚至一直不动。
 */
async function abortCurrentDownload(): Promise<void> {
  clearWatchdog()
  downloadStarted = false
  const token = activeCancelToken
  const pending = activeDownloadPromise
  activeCancelToken = null
  activeDownloadPromise = null
  suppressError = true
  try {
    token?.cancel()
  } catch {
    // 忽略
  }
  try {
    await refreshUpdaterProxy(updaterRoute)
  } catch {
    // 忽略会话重建失败
  }
  if (pending) {
    await Promise.race([pending.catch(() => undefined), wait(3000)])
  }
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

/** 发起一次全新下载（调用方需已切换好线路） */
function startDownloadAttempt(route: UpdaterRoute, myGen: number): void {
  if (gen !== myGen) return
  updaterRoute = route
  resetDownloadRuntime()
  downloadStarted = true
  suppressError = false
  activeCancelToken = null
  activeDownloadPromise = null
  // electron-updater 在 downloadPromise 非空时会复用旧 Promise；丢弃引用确保真正重新下载
  ;(autoUpdater as unknown as { downloadPromise?: unknown }).downloadPromise = null
  lastProgressAt = Date.now()
  // 保留 stalled：自动切换线路重试期间仍显示「停滞 + 重试」，直到真正收到进度才清除
  setStatus({ downloading: true, error: '', speed: 0 })
  const token = new CancellationToken()
  activeCancelToken = token
  const p = autoUpdater.downloadUpdate(token)
  activeDownloadPromise = p
  p.catch((e: unknown) => {
    if (gen !== myGen || activeCancelToken !== token) return
    resetDownloadRuntime()
    setStatus({
      downloading: false,
      stalled: false,
      speed: 0,
      error: friendlyError(e)
    })
  })
  clearWatchdog()
  downloadWatchdog = setInterval(() => {
    if (gen !== myGen || !downloadStarted) return
    if (Date.now() - lastProgressAt < STALL_TIMEOUT) return
    if (stallBusy) return
    stallBusy = true
    enqueueOp(async () => {
      try {
        if (gen !== myGen || !downloadStarted) return
        const stalledRoute = updaterRoute
        if (!autoRetried) {
          // 第一次停滞：切到另一条线路（直连 / 代理互切）自动重试一次
          autoRetried = true
          lastProgressAt = Date.now()
          setStatus({ stalled: true })
          await abortCurrentDownload()
          if (gen !== myGen) return
          const nextRoute: UpdaterRoute = stalledRoute === 'direct' ? 'proxy' : 'direct'
          try {
            await refreshUpdaterProxy(nextRoute)
          } catch {
            // 重建失败仍尝试原链路
          }
          if (gen !== myGen) return
          lastProgressAt = Date.now()
          startDownloadAttempt(nextRoute, myGen)
          return
        }
        // 切换线路后仍停滞：停下并等待用户点「重试」
        await abortCurrentDownload()
        if (gen !== myGen) return
        resetDownloadRuntime()
        setStatus({
          downloading: false,
          stalled: false,
          speed: 0,
          error: '下载长时间没有进度，请检查网络或代理后重试'
        })
      } finally {
        stallBusy = false
      }
    })
  }, WATCHDOG_INTERVAL)
}

/** 重置下载运行时标记（不动 status / gen） */
function resetDownloadRuntime(): void {
  clearWatchdog()
  downloadStarted = false
  activeCancelToken = null
  activeDownloadPromise = null
  suppressError = false
}

/** 统一入口：取消旧下载、按指定路线刷新会话，再发起全新下载 */
function beginDownload(route: UpdaterRoute): void {
  const myGen = ++gen
  resetDownloadRuntime()
  setStatus({
    downloading: true,
    stalled: false,
    progress: 0,
    transferred: 0,
    total: 0,
    speed: 0,
    error: ''
  })
  enqueueOp(async () => {
    if (gen !== myGen) return
    await abortCurrentDownload()
    if (gen !== myGen) return
    try {
      await refreshUpdaterProxy(route)
    } catch {
      // 会话重建失败仍尝试下载，由看门狗兜底
    }
    if (gen !== myGen) return
    startDownloadAttempt(route, myGen)
  })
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
  ipcMain.handle('updater:retry', () => retryDownload())
  ipcMain.handle('updater:install', () => {
    if (!status.downloaded) return { ok: false, message: '更新尚未下载完成' }
    const version = status.version || app.getVersion()
    setUiState('updateLogVersion', version)
    setUiState('updateLogNotes', status.releaseNotes)
    try {
      autoUpdater.quitAndInstall(false, true)
      return { ok: true, message: '' }
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) }
    }
  })
  ipcMain.handle('updater:skip', (_event, version: string) => {
    if (downloadStarted || status.downloading) {
      gen++
      resetDownloadRuntime()
      enqueueOp(async () => {
        await abortCurrentDownload()
      })
    }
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
      downloading: false,
      stalled: false,
      speed: 0,
      transferred: 0,
      total: 0,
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
  autoUpdater.on(
    'download-progress',
    (p: {
      percent?: number
      transferred?: number
      total?: number
      bytesPerSecond?: number
    }) => {
      lastProgressAt = Date.now()
      const total = Number(p.total) || 0
      const transferred = Number(p.transferred) || 0
      const raw = Number.isFinite(Number(p.percent))
        ? Number(p.percent)
        : total > 0
          ? (transferred / total) * 100
          : 0
      const percent = Math.max(0, Math.min(100, Math.round(raw)))
      setStatus({
        downloading: true,
        stalled: false,
        progress: percent,
        transferred,
        total,
        speed: Math.max(0, Math.round(Number(p.bytesPerSecond) || 0)),
        error: ''
      })
    }
  )
  autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
    resetDownloadRuntime()
    setStatus({
      downloading: false,
      stalled: false,
      downloaded: true,
      progress: 100,
      speed: 0,
      available: true,
      version: info.version,
      releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : status.releaseNotes,
      error: ''
    })
  })
  autoUpdater.on('error', (err: Error) => {
    // 主动取消旧请求 / 重建会话时，旧连接可能报错，忽略以免中断新的下载
    if (suppressError || suppressCheckError) return
    resetDownloadRuntime()
    setStatus({
      checking: false,
      downloading: false,
      stalled: false,
      speed: 0,
      upToDate: false,
      error: friendlyError(err)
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
    stalled: false,
    progress: 0,
    transferred: 0,
    total: 0,
    speed: 0,
    releaseNotes: ''
  })

  suppressCheckError = true
  try {
    // 先探测更新源能否直连（本地网络），不通再走代理
    let route = await probeUpdaterRoute(url)
    updaterRoute = route
    try {
      await refreshUpdaterProxy(route)
    } catch {
      // 忽略，继续检查
    }

    const attempt = async (): Promise<void> => {
      autoUpdater.setFeedURL({ provider: 'generic', url })
      await autoUpdater.checkForUpdates()
    }

    try {
      await attempt()
    } catch (e) {
      if (route === 'direct') {
        // 直连能通但检查失败（例如重定向 / 代理环境限制），回退代理再试一次
        route = 'proxy'
        updaterRoute = route
        try {
          await refreshUpdaterProxy(route)
        } catch {
          // 忽略
        }
        await attempt()
      } else {
        throw e
      }
    }
  } catch (e) {
    setStatus({ error: friendlyError(e) })
  } finally {
    suppressCheckError = false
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
  autoRetried = false
  beginDownload(updaterRoute)
  return { ...status }
}

/** 重试下载：下载失败或长时间停滞时由用户点击触发，自动换另一条线路重新下载 */
export function retryDownload(): UpdaterStatus {
  if (!app.isPackaged || !status.available || status.downloaded) {
    return { ...status }
  }
  if (status.downloading && !status.stalled) return { ...status }
  autoRetried = false
  const nextRoute: UpdaterRoute = updaterRoute === 'direct' ? 'proxy' : 'direct'
  beginDownload(nextRoute)
  return { ...status }
}
