import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'

interface IpcResultLike {
  ok?: boolean
  message?: string
  code?: string
}

export interface ApiErrorDetail {
  message: string
  channel: string
  auth: boolean
  network: boolean
}

const apiErrorListeners: Array<(detail: ApiErrorDetail) => void> = []

function emitApiError(detail: ApiErrorDetail): void {
  for (const listener of apiErrorListeners) listener(detail)
}

/** 去掉 Vue 响应式 Proxy，避免 IPC 结构化克隆失败 */
function plainClone<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T
  } catch {
    return value
  }
}

/** 统一拦截 IPC 结果，把登录过期 / 网络异常广播给渲染进程做全局提示 */
async function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  const res = await ipcRenderer.invoke(channel, ...args)
  const r = res as IpcResultLike | null
  if (r && typeof r === 'object' && r.ok === false && typeof r.message === 'string') {
    const msg = r.message
    const auth =
      r.code === 'AUTH_EXPIRED' || /登录已过期|登录已失效|401|unauthorized|token/i.test(msg)
    const network = /连接超时|代理连接失败|网络不可用|连接被中断|网络请求失败/.test(msg)
    if (auth || network) emitApiError({ message: msg, channel, auth, network })
  }
  return res
}

const api = {
  settings: {
    get: () => invoke('settings:get'),
    save: (patch: unknown) => invoke('settings:save', patch),
    switchHost: (host: string) => invoke('settings:switch-host', host)
  },
  auth: {
    login: (param: unknown) => invoke('auth:login', param),
    check: () => invoke('auth:check'),
    // 静默校验：切换域名后的后台校验不弹全局网络/登录提示，避免误扰
    verifyHost: () => ipcRenderer.invoke('auth:check')
  },
  hosts: {
    speed: (hosts: string[]) => invoke('hosts:speed', hosts)
  },
  works: {
    list: (query: unknown) => invoke('works:list', query),
    sameEdition: (work: unknown, force?: boolean) =>
      invoke('works:same-edition', plainClone(work), !!force),
    onSameEditionChanged: (cb: () => void) => {
      // 丢弃回调返回值：回调若返回 Vue 响应式对象等不可克隆值，会抛错并中断同一事件的后续监听
      const listener = (): void => {
        cb()
      }
      ipcRenderer.on('works:same-edition-changed', listener)
      return () => ipcRenderer.removeListener('works:same-edition-changed', listener)
    }
  },
  playlists: {
    list: () => invoke('playlists:list'),
    workStatus: (workId: string) => invoke('playlists:work-status', workId)
  },
  tracks: {
    list: (workId: string) => invoke('tracks:list', workId)
  },
  durations: {
    get: (ids: string[]) => invoke('durations:get', ids),
    fetch: (workId: string) => invoke('durations:fetch', workId)
  },
  media: {
    openExternal: (url: string) => invoke('media:open-external', url),
    fileUrl: (path: string) => invoke('media:file-url', path),
    prepare: (url: string, force?: boolean) => invoke('media:prepare', url, !!force),
    recover: (url: string) => invoke('media:recover', url),
    reset: () => invoke('media:reset'),
    probe: (url: string) => invoke('media:probe', url)
  },
  proxy: {
    test: (mode: 'direct' | 'system' | 'manual', manualUrl?: string) =>
      invoke('proxy:test', mode, manualUrl),
    probeAuto: () => invoke('proxy:probe-auto')
  },
  subtitles: {
    get: (url: string) => invoke('subtitles:get', url),
    local: (rj: string, index: number) =>
      invoke('subtitles:local', rj, index),
    listLocal: () => invoke('subtitles:list-local'),
    readLocal: (source: string, name: string, file: string) =>
      invoke('subtitles:read-local', source, name, file)
  },
  localLibrary: {
    list: () => invoke('local-library:list')
  },
  history: {
    list: () => invoke('history:list'),
    add: (item: unknown) => invoke('history:add', item),
    clear: () => invoke('history:clear')
  },
  aria2: {
    test: () => invoke('aria2:test'),
    add: (uris: string[], dir?: string) => invoke('aria2:add', uris, dir),
    tasks: () => invoke('aria2:tasks'),
    control: (gid: string, action: string) => invoke('aria2:control', gid, action)
  },
  dialog: {
    chooseFolder: (defaultPath?: string) =>
      invoke('dialog:choose-folder', defaultPath)
  },
  search: {
    works: (keyword: string, query: unknown) => invoke('search:works', keyword, query)
  },
  categories: {
    list: (kind: string) => invoke('categories:list', kind)
  },
  favorites: {
    list: (query: unknown) => invoke('favorites:list', query),
    set: (workId: string, rating: number | null) =>
      invoke('favorites:set', workId, rating),
    ids: (force?: boolean) => invoke('favorites:ids', !!force)
  },
  playlistAliases: {
    get: () => invoke('playlist-aliases:get'),
    sync: () => invoke('playlist-aliases:sync'),
    list: (playlistId: string) => invoke('playlist-aliases:list', playlistId),
    add: (playlistId: string, alias: string) => invoke('playlist-aliases:add', playlistId, alias),
    remove: (playlistId: string, alias: string) =>
      invoke('playlist-aliases:remove', playlistId, alias)
  },
  playlist: {
    works: (playlistId: string, query: unknown) =>
      invoke('playlist:works', playlistId, query),
    create: (param: unknown) => invoke('playlist:create', param),
    update: (param: unknown) => invoke('playlist:update', param),
    remove: (id: string) => invoke('playlist:delete', id),
    addWorks: (id: string, works: string[]) =>
      invoke('playlist:add-works', id, works),
    removeWorks: (id: string, works: string[]) =>
      invoke('playlist:remove-works', id, works)
  },
  lyric: {
    control: (cmd: 'toggle-play' | 'prev' | 'next') => invoke('lyric:control', cmd),
    toggle: () => invoke('lyric:toggle'),
    setLocked: (locked: boolean) => invoke('lyric:set-locked', locked),
    close: () => invoke('lyric:close'),
    getState: () => invoke('lyric:get-state'),
    push: (payload: unknown) => invoke('lyric:push', payload),
    getPayload: () => invoke('lyric:get-payload'),
    getStyle: () => invoke('lyric:get-style'),
    setStyle: (style: unknown) => invoke('lyric:set-style', style),
    resize: (width: number, height: number, persist?: boolean) =>
      invoke('lyric:resize', width, height, persist),
    onStyle: (cb: (style: unknown) => void) => {
      const listener = (_event: IpcRendererEvent, style: unknown): void => {
        cb(style)
      }
      ipcRenderer.on('lyric:style', listener)
      return () => ipcRenderer.removeListener('lyric:style', listener)
    },
    onData: (cb: (payload: unknown) => void) => {
      const listener = (_event: IpcRendererEvent, payload: unknown): void => {
        cb(payload)
      }
      ipcRenderer.on('lyric:data', listener)
      return () => ipcRenderer.removeListener('lyric:data', listener)
    },
    onState: (cb: (state: unknown) => void) => {
      const listener = (_event: IpcRendererEvent, state: unknown): void => {
        cb(state)
      }
      ipcRenderer.on('lyric:state', listener)
      return () => ipcRenderer.removeListener('lyric:state', listener)
    }
  },
  window: {
    minimize: () => invoke('window:minimize'),
    toggleMaximize: () => invoke('window:toggle-maximize'),
    close: () => invoke('window:close'),
    setAlwaysOnTop: (value: boolean) => invoke('window:set-always-on-top', value),
    setMini: (mini: boolean) => invoke('window:set-mini', mini)
  },
  backup: {
    export: () => invoke('backup:export'),
    import: () => invoke('backup:import')
  },
  app: {
    setState: (payload: unknown) => invoke('app:state', payload),
    openDlsite: (rj: string) => invoke('app:open-dlsite', rj),
    openOrigin: (rj: string) => invoke('app:open-origin', rj),
    copy: (text: string) => invoke('app:copy', text),
    applyShortcuts: () => invoke('shortcuts:apply'),
    onApiError: (cb: (detail: ApiErrorDetail) => void) => {
      apiErrorListeners.push(cb)
      return () => {
        const idx = apiErrorListeners.indexOf(cb)
        if (idx >= 0) apiErrorListeners.splice(idx, 1)
      }
    },
    onCommand: (cb: (cmd: unknown) => void) => {
      const listener = (_event: IpcRendererEvent, cmd: unknown): void => {
        cb(cmd)
      }
      ipcRenderer.on('app:command', listener)
      return () => ipcRenderer.removeListener('app:command', listener)
    }
  },
  updater: {
    status: () => invoke('updater:status'),
    check: () => invoke('updater:check'),
    download: () => invoke('updater:download'),
    retry: () => invoke('updater:retry'),
    install: () => invoke('updater:install'),
    skip: (version: string) =>
      invoke('updater:skip', version) as Promise<{ marked: boolean; count: number }>,
    onStatus: (cb: (status: unknown) => void) => {
      // 必须丢弃回调返回值：回调若返回响应式 Proxy 等不可克隆对象，
      // contextBridge 会抛出 An object could not be cloned，并中断同一事件后续监听的派发
      const listener = (_event: IpcRendererEvent, status: unknown): void => {
        cb(status)
      }
      ipcRenderer.on('updater:status', listener)
      return () => ipcRenderer.removeListener('updater:status', listener)
    }
  },
  ui: {
    getState: (key: string) => ipcRenderer.sendSync('ui:get-state', key),
    setState: (key: string, value: unknown) => {
      let plain: unknown = value
      try {
        // 去掉 Vue 响应式 Proxy，保证可通过 IPC 结构化克隆
        plain = JSON.parse(JSON.stringify(value))
      } catch {
        // 序列化失败时保持原值
      }
      ipcRenderer.send('ui:set-state', key, plain)
    }
  }
}

contextBridge.exposeInMainWorld('api', api)
