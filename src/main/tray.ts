import {
  app,
  BrowserWindow,
  Menu,
  nativeImage,
  Tray
} from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import type { AppCommand, TrayStatePayload } from '../shared/types'
import { readConfig } from './config'
import { getLyricWindowState, setLyricLocked, toggleLyricWindow } from './lyricWindow'
import { TRAY_ICON_DATA_URL } from './trayIcon'

export type MainCommand = AppCommand | 'toggle-lyric' | 'toggle-window' | 'show-window' | 'quit'

let tray: Tray | null = null
let mainWindow: BrowserWindow | null = null
let quitting = false

const state: TrayStatePayload = {
  playing: false,
  hasTrack: false,
  title: '',
  artist: '',
  nonPrivate: false,
  lyricVisible: false
}

export function setTrayMainWindow(win: BrowserWindow): void {
  mainWindow = win
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })
}

export function markQuitting(): void {
  quitting = true
}

export function isAppQuitting(): boolean {
  return quitting
}

function getMainWindow(): BrowserWindow | null {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow
  return null
}

export function showMainWindow(): void {
  const win = getMainWindow()
  if (!win) return
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
  win.focus()
}

function toggleMainWindow(): void {
  const win = getMainWindow()
  if (!win) return
  if (win.isVisible() && !win.isMinimized()) {
    win.hide()
  } else {
    showMainWindow()
  }
}

function truncate(text: string, max: number): string {
  const t = (text ?? '').trim()
  return t.length > max ? `${t.slice(0, max)}…` : t
}

/** 主进程内部的命令入口（托盘菜单、全局快捷键共用） */
export function sendCommand(cmd: MainCommand): void {
  if (cmd === 'quit') {
    markQuitting()
    app.quit()
    return
  }
  if (cmd === 'toggle-window') {
    toggleMainWindow()
    return
  }
  if (cmd === 'show-window') {
    showMainWindow()
    return
  }
  if (cmd === 'toggle-lyric') {
    // 锁定时先解锁（鼠标穿透状态下无法点窗口按钮），再按一次才隐藏
    if (getLyricWindowState().visible && getLyricWindowState().locked) {
      setLyricLocked(false)
      return
    }
    const lyric = toggleLyricWindow()
    state.lyricVisible = lyric.visible
    refreshTray()
    return
  }
  const win = getMainWindow()
  if (!win) return
  if (win.webContents.isLoading()) {
    win.webContents.once('did-finish-load', () => {
      win.webContents.send('app:command', cmd)
    })
  } else {
    win.webContents.send('app:command', cmd)
  }
}

function buildMenu(): Menu {
  const hasTrack = state.hasTrack
  const nonPrivate = state.nonPrivate || readConfig().nonPrivate
  const lyric = state.lyricVisible || getLyricWindowState().visible

  const template: MenuItemConstructorOptions[] = []

  if (hasTrack && !nonPrivate && state.title) {
    template.push({ label: truncate(state.title, 30), enabled: false })
    template.push({ type: 'separator' })
  }

  template.push(
    {
      label: state.playing ? '暂停' : '播放',
      enabled: hasTrack,
      click: () => sendCommand('toggle-play')
    },
    {
      label: '上一首',
      enabled: hasTrack,
      click: () => sendCommand('prev')
    },
    {
      label: '下一首',
      enabled: hasTrack,
      click: () => sendCommand('next')
    },
    { type: 'separator' },
    {
      label: '桌面歌词',
      type: 'checkbox',
      checked: lyric,
      click: () => sendCommand('toggle-lyric')
    },
    {
      label: '非私人模式',
      type: 'checkbox',
      checked: nonPrivate,
      click: () => sendCommand('toggle-nonprivate')
    },
    { type: 'separator' },
    {
      label: '显示主窗口',
      click: () => showMainWindow()
    },
    {
      label: '退出 HappiEar',
      click: () => sendCommand('quit')
    }
  )

  return Menu.buildFromTemplate(template)
}

function refreshTray(): void {
  if (!tray || tray.isDestroyed()) return
  try {
    tray.setContextMenu(buildMenu())
  } catch {
    // 菜单构建失败不影响托盘存活
  }
  const nonPrivate = state.nonPrivate || readConfig().nonPrivate
  const tip =
    state.hasTrack && state.title && !nonPrivate
      ? `HappiEar · ${truncate(state.title, 36)}`
      : 'HappiEar'
  try {
    tray.setToolTip(tip)
  } catch {
    // 忽略
  }
}

export function updateTrayState(patch: Partial<TrayStatePayload>): void {
  let changed = false
  const apply = <K extends keyof TrayStatePayload>(key: K, value: TrayStatePayload[K]): void => {
    if (state[key] !== value) {
      state[key] = value
      changed = true
    }
  }
  if (patch.playing != null) apply('playing', !!patch.playing)
  if (patch.hasTrack != null) apply('hasTrack', !!patch.hasTrack)
  if (typeof patch.title === 'string') apply('title', patch.title)
  if (typeof patch.artist === 'string') apply('artist', patch.artist)
  if (patch.nonPrivate != null) apply('nonPrivate', !!patch.nonPrivate)
  if (patch.lyricVisible != null) apply('lyricVisible', !!patch.lyricVisible)
  if (changed) refreshTray()
}

export function createTray(): void {
  if (tray && !tray.isDestroyed()) return
  try {
    let icon = nativeImage.createFromDataURL(TRAY_ICON_DATA_URL)
    if (icon.isEmpty()) {
      icon = nativeImage.createEmpty()
    }
    tray = new Tray(icon)
    tray.setToolTip('HappiEar')
    tray.on('click', () => showMainWindow())
    tray.on('double-click', () => showMainWindow())
    refreshTray()
    console.log('[tray] created')
  } catch (e) {
    console.error('[tray] create failed:', e instanceof Error ? e.message : e)
  }
}

export function destroyTray(): void {
  if (tray && !tray.isDestroyed()) {
    tray.destroy()
  }
  tray = null
}
