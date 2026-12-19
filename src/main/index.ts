import { app, BrowserWindow, nativeImage, shell } from 'electron'
import { copyFileSync, existsSync, mkdirSync } from 'fs'
import { join } from 'path'
import { readConfig } from './config'
import { setupHttpSessions } from './http'
import { registerIpc } from './ipc'
import { setMainWindow } from './lyricWindow'
import { applyShortcuts, unregisterShortcuts } from './shortcuts'
import { setupUpdater } from './updater'
import {
  createTray,
  destroyTray,
  isAppQuitting,
  markQuitting,
  setTrayMainWindow,
  showMainWindow
} from './tray'

// 应用名与数据目录固定为 HappiEar，保证开发版和安装版共用同一份登录数据
app.setName('HappiEar')
if (process.platform === 'win32') app.setAppUserModelId('com.happiear.desktop')
const userDataDir = join(app.getPath('appData'), 'HappiEar')
app.setPath('userData', userDataDir)

// 兼容旧目录：首次启动时把旧目录里的配置（含已登录 Token）复制过来
try {
  const target = join(userDataDir, 'config.json')
  const legacy = join(app.getPath('appData'), 'amsr-one', 'config.json')
  if (!existsSync(target) && existsSync(legacy)) {
    mkdirSync(userDataDir, { recursive: true })
    copyFileSync(legacy, target)
  }
} catch {
  // 迁移失败不阻塞启动
}

// 打包版按设置决定是否启用 GPU；开发沙箱始终关闭，避免 GPU 进程崩溃
const gpuAcceleration = app.isPackaged ? readConfig().gpuAcceleration : false
if (!gpuAcceleration) {
  app.disableHardwareAcceleration()
  app.commandLine.appendSwitch('disable-gpu')
  app.commandLine.appendSwitch('disable-gpu-compositing')
}
app.commandLine.appendSwitch('no-sandbox')

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

function getWindowIcon(): Electron.NativeImage | undefined {
  try {
    const iconPath = join(app.getAppPath(), 'resources', 'icon.png')
    if (existsSync(iconPath)) {
      const img = nativeImage.createFromPath(iconPath)
      if (!img.isEmpty()) return img
    }
  } catch {
    // 图标缺失时退回系统默认图标
  }
  return undefined
}

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#07090e',
    title: 'HappiEar',
    icon: getWindowIcon(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      // 自用客户端：允许本地曲库通过 file:// 播放音频
      webSecurity: false,
      // 隐藏到托盘时仍保持歌词与托盘状态同步，不被后台节流
      backgroundThrottling: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow.show())
  setMainWindow(mainWindow)
  setTrayMainWindow(mainWindow)

  // 关闭窗口时按设置最小化到托盘（真正退出走托盘菜单或 before-quit）
  mainWindow.on('close', (event) => {
    if (!isAppQuitting() && readConfig().closeToTray) {
      event.preventDefault()
      mainWindow.hide()
    }
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(async () => {
  try {
    await setupHttpSessions()
  } catch (e) {
    console.warn('[http] 会话代理初始化失败，将使用默认网络栈', e)
  }
  registerIpc()
  createWindow()
  setupUpdater(() => BrowserWindow.getAllWindows()[0] ?? null)
  createTray()
  const shortcutResult = applyShortcuts()
  if (!shortcutResult.ok) console.warn('[shortcuts]', shortcutResult.message)
  else console.log('[shortcuts] applied')

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('second-instance', () => {
  showMainWindow()
})

app.on('before-quit', () => {
  markQuitting()
})

app.on('will-quit', () => {
  unregisterShortcuts()
  destroyTray()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
