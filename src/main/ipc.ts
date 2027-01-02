import {
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  shell
} from 'electron'
import type {
  AppConfig,
  CategoryKind,
  DesktopLyricPayload,
  HistoryItem,
  LoginParam,
  PlaylistCreateParam,
  PlaylistUpdateParam,
  TrayStatePayload,
  WorkItem,
  WorksQuery,
  SwitchHostResult
} from '../shared/types'
import {
  login,
  checkLogin,
  listWorks,
  listPlaylists,
  getWorkPlaylistStatus,
  listTracks,
  getSubtitle,
  searchWorks,
  listFavorites,
  setFavorite,
  getFavoriteIds,
  listCategories,
  listPlaylistWorks,
  createPlaylist,
  updatePlaylist,
  deletePlaylist,
  changePlaylistWorks,
  testAria2,
  addAria2Downloads,
  listAria2Tasks,
  controlAria2Task,
  clearAccountCaches,
  speedTestHosts
} from './api'
import { existsSync } from 'fs'
import { pathToFileURL } from 'url'
import { readConfig, saveConfig, switchHostKeepingLogin } from './config'
import {
  applyDefaultSessionProxy,
  applyManualProxy,
  prepareMediaRoute,
  probeAutoProxy,
  probeMediaStatus,
  recoverMediaRoute,
  resetMediaNetwork,
  testProxy
} from './http'
import { addHistory, clearHistory, listHistory } from './history'
import { readLocalSubtitleFile, resolveLocalSubtitle, scanLocalSubtitles } from './localSubtitles'
import { scanLocalLibrary } from './localLibrary'
import { addAlias, getAliases, pruneAliases, readAliases, removeAlias } from './playlistAliases'
import {
  fetchWorkDuration,
  getCachedDurations,
  saveDurationFromGroups
} from './workDurations'
import { applyShortcuts } from './shortcuts'
import { findSameEditionWorks, invalidateSameEditionCache } from './sameEdition'
import { exportBackup, importBackup } from './backup'
import { sendCommand, updateTrayState } from './tray'
import { registerUiStateIpc } from './uiState'
import {
  getLastLyricPayload,
  getLyricStyle,
  getLyricWindowState,
  hideLyricWindow,
  initLyricStyle,
  pushLyricPayload,
  refreshLyricState,
  resizeLyricWindow,
  setLyricLocked,
  setLyricStyle,
  toggleLyricWindow
} from './lyricWindow'
import type { LyricStyle } from '../shared/types'

/** 收藏 / 歌单变动后清索引并广播，让已打开的作品详情页（含后台标签）及时刷新同源提示 */
function notifySameEditionChanged(): void {
  invalidateSameEditionCache()
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('works:same-edition-changed')
  }
}

export function registerIpc(): void {
  registerUiStateIpc()
  initLyricStyle()
  ipcMain.handle('settings:get', () => readConfig())
  ipcMain.handle('settings:save', async (_event, patch: Partial<AppConfig>) => {
    const before = readConfig()
    const next = saveConfig(patch ?? {})
    // 桌面歌词解锁快捷键变化时，通知歌词窗口更新锁定提示
    if (patch?.shortcuts && next.shortcuts.toggleLyric !== before.shortcuts.toggleLyric) {
      refreshLyricState()
    }
    // 代理地址 / 模式变更时立即应用到专用会话，并同步媒体用的默认会话
    if (patch && (patch.proxyUrl !== undefined || patch.proxyMode !== undefined)) {
      await applyManualProxy()
      await applyDefaultSessionProxy()
    }
    // 服务器地址或账号变更时清理按账号缓存的数据；网络同步放后台，不阻塞切换 / 保存
    if (patch && (patch.host !== undefined || patch.token !== undefined)) {
      const hostChanged = before.host !== next.host
      const tokenChanged = before.token !== next.token
      if (tokenChanged) {
        clearAccountCaches()
        notifySameEditionChanged()
        void (async () => {
          try {
            const res = await listPlaylists()
            if (res.ok && res.data) pruneAliases(res.data.playlists.map((p) => p.id))
          } catch {
            // 同步失败不影响设置保存，下次打开详情时会再清理
          }
        })()
      } else if (hostChanged) {
        notifySameEditionChanged()
      }
    }
    return next
  })
  // 直接切换域名：不重新登录、不阻塞等待网络校验，保留当前登录态与界面状态
  ipcMain.handle(
    'settings:switch-host',
    async (_event, host: string): Promise<SwitchHostResult> => {
      const target = String(host ?? '').trim()
      if (!/^https?:\/\//i.test(target)) {
        return {
          ok: false,
          message: '域名地址需以 http:// 或 https:// 开头',
          host: '',
          hasToken: false,
          changedToken: false
        }
      }
      const { config, changedToken } = switchHostKeepingLogin(target)
      if (changedToken) {
        clearAccountCaches()
        void (async () => {
          try {
            const res = await listPlaylists()
            if (res.ok && res.data) pruneAliases(res.data.playlists.map((p) => p.id))
          } catch {
            // 忽略后台同步失败
          }
        })()
      }
      notifySameEditionChanged()
      return {
        ok: true,
        message: '',
        host: config.host,
        hasToken: !!config.token,
        changedToken
      }
    }
  )
  ipcMain.handle(
    'proxy:test',
    async (_event, mode: 'direct' | 'system' | 'manual', manualUrl?: string) =>
      testProxy(mode ?? 'system', manualUrl)
  )
  ipcMain.handle('proxy:probe-auto', () => probeAutoProxy())
  ipcMain.handle('auth:login', async (_event, param: LoginParam) => {
    const res = await login(param)
    if (res.ok) notifySameEditionChanged()
    return res
  })
  ipcMain.handle('auth:check', () => checkLogin())
  ipcMain.handle('hosts:speed', (_event, hosts: string[]) =>
    speedTestHosts(Array.isArray(hosts) ? hosts : [])
  )
  ipcMain.handle('works:list', (_event, query: WorksQuery) => listWorks(query ?? {}))
  ipcMain.handle('playlists:list', () => listPlaylists())
  ipcMain.handle('playlists:work-status', async (_event, workId: string) => {
    const res = await getWorkPlaylistStatus(workId ?? '')
    // 列表加载成功后按有效歌单 id 清理别名映射，避免无效歌单 / 空值堆积
    if (res.ok && res.data) {
      pruneAliases(res.data.playlists.map((p) => p.id))
    }
    return res
  })
  // 按当前账号的有效歌单同步别名：清理已删除 / 不属于本账号的歌单映射
  ipcMain.handle('playlist-aliases:sync', async () => {
    const res = await listPlaylists()
    if (res.ok && res.data) pruneAliases(res.data.playlists.map((p) => p.id))
    return readAliases()
  })
  ipcMain.handle('playlist-aliases:get', () => readAliases())
  ipcMain.handle('playlist-aliases:list', (_event, playlistId: string) => getAliases(playlistId))
  ipcMain.handle('playlist-aliases:add', (_event, playlistId: string, alias: string) =>
    addAlias(playlistId, alias)
  )
  ipcMain.handle('playlist-aliases:remove', (_event, playlistId: string, alias: string) =>
    removeAlias(playlistId, alias)
  )
  ipcMain.handle('tracks:list', async (_event, workId: string) => {
    const res = await listTracks(workId ?? '')
    if (res.ok && res.data) saveDurationFromGroups(workId ?? '', res.data.groups ?? [])
    return res
  })
  ipcMain.handle('durations:get', (_event, ids: string[]) =>
    getCachedDurations(Array.isArray(ids) ? ids : [])
  )
  ipcMain.handle('durations:fetch', (_event, workId: string) =>
    fetchWorkDuration(workId ?? '')
  )
  // 本地文件路径转 file:// URL，供下载完成后直接播放
  ipcMain.handle('media:file-url', (_event, filePath: string) => {
    const value = String(filePath ?? '').trim()
    if (!value || !existsSync(value)) return ''
    return pathToFileURL(value).href
  })
  // 用系统默认播放器打开媒体直链（视频内嵌失败时的兜底）
  ipcMain.handle('media:open-external', async (_event, url: string) => {
    const value = String(url ?? '').trim()
    let parsed: URL
    try {
      parsed = new URL(value)
    } catch {
      return { ok: false, message: '媒体地址无效' }
    }
    if (!['http:', 'https:', 'file:'].includes(parsed.protocol)) {
      return { ok: false, message: '仅支持网络或本地媒体地址' }
    }
    try {
      await shell.openExternal(parsed.toString())
      return { ok: true, message: '' }
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) }
    }
  })
  // 播放前探测音频源线路（先直连，不通再代理），并应用到媒体默认会话
  ipcMain.handle('media:prepare', (_event, url: string, force?: boolean) =>
    prepareMediaRoute(String(url ?? ''), !!force)
  )
  // 播放失败/停滞时切换线路并清理旧连接
  ipcMain.handle('media:recover', (_event, url: string) => recoverMediaRoute(String(url ?? '')))
  // 手动重试/切换代理节点后：清空线路记录、断开旧连接与缓存
  ipcMain.handle('media:reset', () => resetMediaNetwork())
  // 卡顿提示弹窗：只探测音频源直连与代理是否可达
  ipcMain.handle('media:probe', (_event, url: string) => probeMediaStatus(String(url ?? '')))
  ipcMain.handle('subtitles:get', (_event, url: string) => getSubtitle(url ?? ''))
  ipcMain.handle('subtitles:local', (_event, rj: string, index: number) =>
    resolveLocalSubtitle(rj ?? '', Number(index) || 0)
  )
  ipcMain.handle('subtitles:list-local', () => scanLocalSubtitles())
  ipcMain.handle('subtitles:read-local', (_event, source: string, name: string, file: string) =>
    readLocalSubtitleFile(source ?? '', name ?? '', file ?? '')
  )
  ipcMain.handle('local-library:list', () => scanLocalLibrary())
  ipcMain.handle('app:state', (_event, payload: Partial<TrayStatePayload>) => {
    if (payload && typeof payload === 'object') updateTrayState(payload)
  })
  // 只允许打开 DLsite 商品页，避免渲染层传入任意地址
  ipcMain.handle('app:open-dlsite', async (_event, rj: string) => {
    const digits = String(rj ?? '')
      .trim()
      .replace(/^rj/i, '')
      .replace(/\D/g, '')
      .padStart(8, '0')
    if (!/^\d{8}$/.test(digits)) return { ok: false, message: 'RJ 号无效' }
    const url = `https://www.dlsite.com/home/work/=/product_id/RJ${digits}.html`
    try {
      await shell.openExternal(url)
      return { ok: true, message: '' }
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) }
    }
  })
  // 打开原网站作品页：按配置的 host 推导站点域名，只接受合法 RJ 号
  ipcMain.handle('app:open-origin', async (_event, rj: string) => {
    const digits = String(rj ?? '')
      .trim()
      .replace(/^rj/i, '')
      .replace(/\D/g, '')
      .padStart(8, '0')
    if (!/^\d{8}$/.test(digits)) return { ok: false, message: 'RJ 号无效' }
    let origin = 'https://asmr-300.com'
    try {
      const host = new URL(readConfig().host)
      // api.asmr-300.com -> asmr-300.com；保留端口（本地/局域网场景）
      const hostname = host.hostname.replace(/^api\./i, '')
      origin = `${host.protocol}//${hostname}${host.port ? ':' + host.port : ''}`
    } catch {
      // 配置无效时用默认域名
    }
    const url = `${origin}/work/RJ${digits}?path=%5B%5D#work-tree`
    try {
      await shell.openExternal(url)
      return { ok: true, message: '' }
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) }
    }
  })
  ipcMain.handle('app:copy', (_event, text: string) => {
    const value = String(text ?? '')
    if (!value) return { ok: false, message: '内容为空' }
    try {
      clipboard.writeText(value)
      return { ok: true, message: '' }
    } catch (e) {
      return { ok: false, message: e instanceof Error ? e.message : String(e) }
    }
  })
  ipcMain.handle('shortcuts:apply', () => applyShortcuts())
  ipcMain.handle('backup:export', () => exportBackup())
  ipcMain.handle('backup:import', () => importBackup())
  ipcMain.handle('history:list', () => listHistory())
  ipcMain.handle('history:add', (_event, item: HistoryItem) => addHistory(item))
  ipcMain.handle('history:clear', () => clearHistory())
  ipcMain.handle('aria2:test', () => testAria2())
  ipcMain.handle('aria2:add', (_event, uris: string[], dir?: string) =>
    addAria2Downloads(uris ?? [], dir)
  )
  ipcMain.handle('aria2:tasks', () => listAria2Tasks())
  ipcMain.handle('aria2:control', (_event, gid: string, action: 'pause' | 'resume' | 'remove' | 'clear') =>
    controlAria2Task(gid ?? '', action)
  )
  ipcMain.handle('dialog:choose-folder', async (event, defaultPath?: string) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = {
      properties: ['openDirectory' as const],
      defaultPath: defaultPath && defaultPath.trim() ? defaultPath.trim() : undefined
    }
    const res = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    return {
      ok: true,
      message: '',
      canceled: res.canceled,
      path: res.canceled ? '' : (res.filePaths[0] ?? '')
    }
  })

  ipcMain.handle('search:works', (_event, keyword: string, query: WorksQuery) =>
    searchWorks(keyword ?? '', query ?? {})
  )
  ipcMain.handle('categories:list', (_event, kind: CategoryKind) => listCategories(kind))
  ipcMain.handle('favorites:list', (_event, query: WorksQuery) => listFavorites(query ?? {}))
  ipcMain.handle('favorites:set', async (_event, workId: string, rating: number | null) => {
    const res = await setFavorite(workId ?? '', rating == null ? null : Number(rating))
    if (res.ok) notifySameEditionChanged()
    return res
  })
  ipcMain.handle('favorites:ids', (_event, force: boolean) => getFavoriteIds(!!force))
  ipcMain.handle('works:same-edition', (_event, work: WorkItem, force: boolean) =>
    findSameEditionWorks(work ?? ({} as WorkItem), !!force)
  )
  ipcMain.handle('playlist:works', (_event, playlistId: string, query: WorksQuery) =>
    listPlaylistWorks(playlistId ?? '', query ?? {})
  )
  ipcMain.handle('playlist:create', async (_event, param: PlaylistCreateParam) => {
    const res = await createPlaylist(param ?? { name: '', description: '', privacy: 0 })
    if (res.ok) notifySameEditionChanged()
    return res
  })
  ipcMain.handle('playlist:update', (_event, param: PlaylistUpdateParam) =>
    updatePlaylist(param ?? { id: '', name: '', description: '', privacy: 0 })
  )
  ipcMain.handle('playlist:delete', async (_event, id: string) => {
    const res = await deletePlaylist(id ?? '')
    if (res.ok) notifySameEditionChanged()
    return res
  })
  ipcMain.handle('playlist:add-works', async (_event, id: string, works: string[]) => {
    const res = await changePlaylistWorks(id ?? '', Array.isArray(works) ? works : [], true)
    if (res.ok) notifySameEditionChanged()
    return res
  })
  ipcMain.handle('playlist:remove-works', async (_event, id: string, works: string[]) => {
    const res = await changePlaylistWorks(id ?? '', Array.isArray(works) ? works : [], false)
    if (res.ok) notifySameEditionChanged()
    return res
  })

  ipcMain.handle('lyric:toggle', () => toggleLyricWindow())
  ipcMain.handle('lyric:set-locked', (_event, locked: boolean) => setLyricLocked(!!locked))
  ipcMain.handle('lyric:close', () => hideLyricWindow())
  ipcMain.handle('lyric:get-state', () => getLyricWindowState())
  // 桌面歌词窗口的播放控制：转发到主窗口命令通道（与托盘 / 快捷键同一条链路）
  ipcMain.handle('lyric:control', (_event, cmd: 'toggle-play' | 'prev' | 'next') => {
    if (cmd === 'toggle-play' || cmd === 'prev' || cmd === 'next') sendCommand(cmd)
  })
  ipcMain.handle('lyric:push', (_event, payload: DesktopLyricPayload) => {
    pushLyricPayload(payload ?? { current: '', next: '', hint: '' })
  })
  ipcMain.handle('lyric:get-payload', () => getLastLyricPayload())
  ipcMain.handle('lyric:get-style', () => getLyricStyle())
  ipcMain.handle('lyric:set-style', (_event, style: LyricStyle) => setLyricStyle(style ?? {}))
  ipcMain.handle('lyric:resize', (_event, width: number, height: number, persist?: boolean) =>
    resizeLyricWindow(width, height, persist !== false)
  )

  ipcMain.handle('window:minimize', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.minimize()
  })
  ipcMain.handle('window:toggle-maximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return false
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
    return win.isMaximized()
  })
  ipcMain.handle('window:close', (event) => {
    BrowserWindow.fromWebContents(event.sender)?.close()
  })
  ipcMain.handle('window:set-always-on-top', (event, value: boolean) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    win?.setAlwaysOnTop(!!value)
    return !!value
  })
  ipcMain.handle('window:set-mini', (event, mini: boolean) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return false
    // 最大化状态下 setSize 不会生效，必须先解除最大化
    if (win.isMaximized()) win.unmaximize()
    win.setMinimumSize(0, 0)
    if (mini) {
      win.setSize(860, 180)
    } else {
      win.setSize(1320, 860)
      win.setMinimumSize(1120, 720)
    }
    return !!mini
  })
}
