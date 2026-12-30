import { app, BrowserWindow, screen } from 'electron'
import { join } from 'path'
import type { DesktopLyricPayload, LyricStyle, LyricWindowState } from '../shared/types'
import { readConfig, saveConfig } from './config'

let mainWindow: BrowserWindow | null = null
let lyricWindow: BrowserWindow | null = null
let lastPayload: DesktopLyricPayload = {
  current: '',
  next: '',
  hint: '还没有正在播放的作品',
  playing: false
}
const lyricState: LyricWindowState = { visible: false, locked: false }
/** 上一次推送的播放状态，用于识别「开始播放」这一动作 */
let lastPlaying = false

/** 当前歌词配色（主进程缓存，供新窗口立即拿到） */
let lyricStyle: LyricStyle = { color: '#a9c6ff', nextColor: '#b9c2d0', bgOpacity: 58, fontSize: 21 }

/** 置顶保活定时器：窗口可见时周期性重申最前，防止被游戏或其他置顶程序覆盖 */
let topMostTimer: ReturnType<typeof setInterval> | null = null

/**
 * 把歌词窗口重新提到 Windows 置顶栈最前。
 * Chromium 对相同的 alwaysOnTop 状态会跳过 SetWindowPos，所以先撤销再以最高级别重设；
 * 不改变窗口位置、大小与焦点，不会闪烁。
 */
function enforceTopMost(): void {
  const win = lyricWindow
  if (!win || win.isDestroyed() || !lyricState.visible) return
  win.setAlwaysOnTop(false)
  win.setAlwaysOnTop(true, 'screen-saver')
}

function startTopMostKeepAlive(): void {
  if (topMostTimer) return
  topMostTimer = setInterval(() => enforceTopMost(), 2000)
}

function stopTopMostKeepAlive(): void {
  if (!topMostTimer) return
  clearInterval(topMostTimer)
  topMostTimer = null
}

app.on('browser-window-focus', () => enforceTopMost())

export function setMainWindow(win: BrowserWindow): void {
  mainWindow = win
  win.on('closed', () => {
    mainWindow = null
    destroyLyricWindow()
  })
}

/** 状态快照附带当前解锁快捷键，避免提示里写死默认组合键 */
function snapshotState(): LyricWindowState {
  return {
    ...lyricState,
    unlockShortcut: readConfig().shortcuts.toggleLyric || ''
  }
}

function broadcastState(): void {
  const snapshot = snapshotState()
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('lyric:state', snapshot)
  }
  if (lyricWindow && !lyricWindow.isDestroyed()) {
    lyricWindow.webContents.send('lyric:state', snapshot)
  }
}

/** 快捷键变更后立即同步到桌面歌词窗口 */
export function refreshLyricState(): void {
  broadcastState()
}

function applyLock(): void {
  if (!lyricWindow || lyricWindow.isDestroyed()) return
  if (lyricState.locked) {
    lyricWindow.setIgnoreMouseEvents(true, { forward: true })
  } else {
    lyricWindow.setIgnoreMouseEvents(false)
  }
  // 切换鼠标穿透会改窗口扩展样式，容易被其他置顶窗口抢前，立即重申最前
  enforceTopMost()
}

function createLyricWindow(): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay()
  const cfg = readConfig()
  const width = cfg.lyricWindowWidth
  const height = cfg.lyricWindowHeight
  const x = Math.round(workArea.x + (workArea.width - width) / 2)
  const y = Math.round(workArea.y + (workArea.height - height) / 2)

  const win = new BrowserWindow({
    width,
    height,
    x,
    y,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    title: 'HappiEar 桌面歌词',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  win.setAlwaysOnTop(true, 'screen-saver')

  win.on('closed', () => {
    if (lyricWindow === win) {
      stopTopMostKeepAlive()
      lyricWindow = null
      lyricState.visible = false
      lyricState.locked = false
      broadcastState()
    }
  })

  win.webContents.on('did-finish-load', () => {
    if (win.isDestroyed()) return
    win.webContents.send('lyric:data', lastPayload)
    win.webContents.send('lyric:state', { ...lyricState })
    win.webContents.send('lyric:style', { ...lyricStyle })
  })

  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return
    if (lyricState.visible) win.showInactive()
    applyLock()
    startTopMostKeepAlive()
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#desktop-lyric`)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'desktop-lyric' })
  }
  return win
}

/** 显示桌面歌词窗口（已显示时保持原状，不切换） */
export function showLyricWindow(): LyricWindowState {
  if (lyricState.visible) return snapshotState()

  lyricState.visible = true
  lyricState.locked = false

  if (!lyricWindow || lyricWindow.isDestroyed()) {
    lyricWindow = createLyricWindow()
    broadcastState()
  } else {
    lyricWindow.webContents.send('lyric:data', lastPayload)
    lyricWindow.showInactive()
    applyLock()
    startTopMostKeepAlive()
    broadcastState()
  }
  return snapshotState()
}

export function toggleLyricWindow(): LyricWindowState {
  if (lyricState.visible) {
    hideLyricWindow()
    return snapshotState()
  }
  return showLyricWindow()
}

export function hideLyricWindow(): LyricWindowState {
  stopTopMostKeepAlive()
  if (lyricWindow && !lyricWindow.isDestroyed()) {
    lyricWindow.hide()
  }
  lyricState.visible = false
  lyricState.locked = false
  applyLock()
  broadcastState()
  return snapshotState()
}

export function setLyricLocked(locked: boolean): LyricWindowState {
  if (!lyricState.visible) return snapshotState()
  lyricState.locked = !!locked
  applyLock()
  broadcastState()
  return snapshotState()
}

export function getLyricWindowState(): LyricWindowState {
  return snapshotState()
}

export function pushLyricPayload(payload: DesktopLyricPayload): void {
  const wasPlaying = lastPlaying
  lastPayload = {
    current: typeof payload?.current === 'string' ? payload.current : '',
    next: typeof payload?.next === 'string' ? payload.next : '',
    hint: typeof payload?.hint === 'string' ? payload.hint : '',
    playing: payload?.playing === true
  }
  lastPlaying = lastPayload.playing
  if (lyricWindow && !lyricWindow.isDestroyed()) {
    lyricWindow.webContents.send('lyric:data', lastPayload)
  }
  // 仅在「开始播放」这一刻自动弹出；播放中手动关闭后，后续歌词行推送不会再次强行弹出
  if (lastPlaying && !wasPlaying && readConfig().lyricAutoShow && !lyricState.visible) {
    showLyricWindow()
  }
}

export function getLastLyricPayload(): DesktopLyricPayload {
  return { ...lastPayload }
}

/** 从配置初始化缓存配色（启动时调用） */
export function initLyricStyle(): void {
  const cfg = readConfig()
  lyricStyle = {
    color: cfg.lyricColor,
    nextColor: cfg.lyricNextColor,
    bgOpacity: cfg.lyricBgOpacity,
    fontSize: cfg.lyricFontSize
  }
}

/** 更新歌词配色并广播到桌面歌词窗口（同时持久化） */
export function setLyricStyle(next: LyricStyle): LyricStyle {
  const cfg = readConfig()
  const opacity = typeof next?.bgOpacity === 'number' ? next.bgOpacity : cfg.lyricBgOpacity
  const fontSize = typeof next?.fontSize === 'number' ? next.fontSize : cfg.lyricFontSize
  lyricStyle = {
    color: next?.color || cfg.lyricColor,
    nextColor: next?.nextColor || cfg.lyricNextColor,
    bgOpacity: Math.round(Math.min(100, Math.max(0, opacity))),
    fontSize: Math.round(Math.min(48, Math.max(12, fontSize)))
  }
  saveConfig({
    lyricColor: lyricStyle.color,
    lyricNextColor: lyricStyle.nextColor,
    lyricBgOpacity: lyricStyle.bgOpacity,
    lyricFontSize: lyricStyle.fontSize
  })
  if (lyricWindow && !lyricWindow.isDestroyed()) {
    lyricWindow.webContents.send('lyric:style', { ...lyricStyle })
  }
  return { ...lyricStyle }
}

export function getLyricStyle(): LyricStyle {
  return { ...lyricStyle }
}

/** 桌面歌词窗口拖拽调整大小：即时应用；persist=true 时落盘 */
export function resizeLyricWindow(width: number, height: number, persist = true): void {
  const w = Math.round(Math.min(2400, Math.max(360, Number(width) || 0)))
  const h = Math.round(Math.min(600, Math.max(72, Number(height) || 0)))
  if (lyricWindow && !lyricWindow.isDestroyed()) {
    lyricWindow.setSize(w, h)
  }
  if (persist) saveConfig({ lyricWindowWidth: w, lyricWindowHeight: h })
}

export function destroyLyricWindow(): void {
  stopTopMostKeepAlive()
  if (lyricWindow && !lyricWindow.isDestroyed()) lyricWindow.destroy()
  lyricWindow = null
  lyricState.visible = false
  lyricState.locked = false
}
