<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import AppTitleBar from './components/AppTitleBar.vue'
import AppSidebar from './components/AppSidebar.vue'
import AppTabs from './components/AppTabs.vue'
import PlayerBar from './components/PlayerBar.vue'
import DiscoverView from './views/DiscoverView.vue'
import DetailView from './views/DetailView.vue'
import NowPlayingView from './views/NowPlayingView.vue'
import SettingsView from './views/SettingsView.vue'
import PlaylistsView from './views/PlaylistsView.vue'
import PlaylistDetailView from './views/PlaylistDetailView.vue'
import SearchView from './views/SearchView.vue'
import CategoriesView from './views/CategoriesView.vue'
import FavoritesView from './views/FavoritesView.vue'
import HistoryView from './views/HistoryView.vue'
import DownloadView from './views/DownloadView.vue'
import LocalSubtitlesView from './views/LocalSubtitlesView.vue'
import LocalLibraryView from './views/LocalLibraryView.vue'
import StatsView from './views/StatsView.vue'
import UpdateDialog from './components/UpdateDialog.vue'
import ProxyGuideDialog from './components/ProxyGuideDialog.vue'
import LoadStuckDialog from './components/LoadStuckDialog.vue'
import AppToast from './components/AppToast.vue'
import { useCopy } from './composables/useCopy'
import { useSession } from './composables/useSession'
import { usePlayer } from './composables/usePlayer'
import { useAppBridge } from './composables/useAppBridge'
import { DIRECT_TYPES, SECTION_TITLES, type TabState, type TabType } from './tabs'
import type { PlaylistItem, UpdaterStatus, WorkItem } from '../../shared/types'

const { toastText: copyToastText } = useCopy()

/** 标签页：每个标签保留自己的页面与状态；关闭软件后再打开恢复全部标签和当前标签 */
const TABS_STORAGE_KEY = 'happiear:tabs'
const LEGACY_NAV_KEY = 'happiear:lastView'
const MAX_TABS = 16
const ALL_TYPES: TabType[] = [
  'discover',
  'search',
  'tags',
  'star',
  'playlists',
  'playlist-detail',
  'history',
  'subtitles',
  'downloads',
  'local-library',
  'stats',
  'settings',
  'detail',
  'nowplaying'
]

interface SavedTabs {
  tabs: TabState[]
  activeId: string
}

function sanitizeTab(raw: unknown): TabState | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Partial<TabState>
  if (typeof r.id !== 'string' || !r.id) return null
  if (typeof r.type !== 'string' || !ALL_TYPES.includes(r.type as TabType)) return null
  const type = r.type as TabType
  if (type === 'detail' && !(r.work && typeof r.work === 'object')) return null
  if (type === 'playlist-detail' && !(r.playlist && typeof r.playlist === 'object')) return null
  return {
    id: r.id,
    type,
    title:
      typeof r.title === 'string' && r.title ? r.title : (SECTION_TITLES[type] ?? '页面'),
    work: r.work && typeof r.work === 'object' ? (r.work as WorkItem) : null,
    playlist:
      r.playlist && typeof r.playlist === 'object' ? (r.playlist as PlaylistItem) : null,
    searchSeed: typeof r.searchSeed === 'string' ? r.searchSeed : ''
  }
}

function defaultTabs(): SavedTabs {
  const tab: TabState = { id: 'view:discover', type: 'discover', title: '全部' }
  return { tabs: [tab], activeId: tab.id }
}

/** 兼容旧版本的单页面状态（ui-state.nav / localStorage），迁移成标签页 */
function migrateLegacyNav(): SavedTabs | null {
  let nav: {
    view?: string
    work?: WorkItem | null
    playlist?: PlaylistItem | null
    searchSeed?: string
  } | null = null
  try {
    const fromMain = window.api.ui.getState<typeof nav>('nav')
    if (fromMain && typeof fromMain === 'object') nav = fromMain
  } catch {
    nav = null
  }
  if (!nav) {
    try {
      const raw = localStorage.getItem(LEGACY_NAV_KEY)
      if (raw) nav = JSON.parse(raw)
    } catch {
      nav = null
    }
  }
  if (!nav || typeof nav.view !== 'string') return null
  const v = nav.view
  const base: TabState = { id: 'view:discover', type: 'discover', title: '全部' }

  if (DIRECT_TYPES.includes(v as TabType)) {
    const type = v as TabType
    const tab: TabState = {
      id: `view:${type}`,
      type,
      title: SECTION_TITLES[type] ?? type,
      searchSeed: type === 'search' && typeof nav.searchSeed === 'string' ? nav.searchSeed : ''
    }
    if (type === 'search' && tab.searchSeed) tab.title = searchTitle(tab.searchSeed)
    return { tabs: [tab], activeId: tab.id }
  }
  if (v === 'detail' && nav.work) {
    const tab: TabState = {
      id: `work:${nav.work.id || nav.work.rj || Date.now()}`,
      type: 'detail',
      title: nav.work.title || '作品详情',
      work: nav.work
    }
    return { tabs: [base, tab], activeId: tab.id }
  }
  if (v === 'playlist-detail' && nav.playlist) {
    const tab: TabState = {
      id: `playlist:${nav.playlist.id}`,
      type: 'playlist-detail',
      title: nav.playlist.name || '播放列表',
      playlist: nav.playlist
    }
    return { tabs: [base, tab], activeId: tab.id }
  }
  return null
}

function loadSavedTabs(): SavedTabs {
  let data: Partial<SavedTabs> | null = null
  try {
    const fromMain = window.api.ui.getState<Partial<SavedTabs>>('tabs')
    if (fromMain && typeof fromMain === 'object') data = fromMain
  } catch {
    data = null
  }
  if (!data) {
    try {
      const raw = localStorage.getItem(TABS_STORAGE_KEY)
      if (raw) data = JSON.parse(raw) as Partial<SavedTabs>
    } catch {
      data = null
    }
  }
  if (data && Array.isArray(data.tabs)) {
    const seen = new Set<string>()
    const valid: TabState[] = []
    for (const raw of data.tabs) {
      const tab = sanitizeTab(raw)
      if (!tab || seen.has(tab.id)) continue
      seen.add(tab.id)
      valid.push(tab)
      if (valid.length >= MAX_TABS) break
    }
    if (valid.length > 0) {
      const activeId =
        typeof data.activeId === 'string' && valid.some((t) => t.id === data.activeId)
          ? data.activeId
          : valid[0].id
      return { tabs: valid, activeId }
    }
  }
  return migrateLegacyNav() ?? defaultTabs()
}

const initial = loadSavedTabs()
const tabs = ref<TabState[]>(initial.tabs)
const activeId = ref<string>(initial.activeId)
const mounted = reactive<Record<string, boolean>>({})
mounted[initial.activeId] = true

/** 激活历史（用于「返回」按钮 / 正在播放返回） */
const historyStack = ref<string[]>([])
let tabSeq = 0

const activeTab = computed(
  () => tabs.value.find((t) => t.id === activeId.value) ?? tabs.value[0] ?? null
)

const sidebarActive = computed(() => {
  const type = activeTab.value?.type
  if (!type) return ''
  if (type === 'playlist-detail') return 'playlists'
  if (type === 'detail' || type === 'nowplaying') return ''
  return type
})

function nextId(prefix: string): string {
  tabSeq += 1
  return `${prefix}:${Date.now().toString(36)}-${tabSeq}`
}

function persistTabs(): void {
  const payload: SavedTabs = { tabs: tabs.value, activeId: activeId.value }
  try {
    // 深拷贝去掉 Vue 响应式 Proxy，才能通过预加载桥接传入主进程
    window.api.ui.setState('tabs', JSON.parse(JSON.stringify(payload)))
  } catch {
    // 存储失败不影响使用
  }
  try {
    localStorage.setItem(TABS_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // 存储失败不影响使用
  }
}

watch([tabs, activeId], persistTabs, { deep: true })
persistTabs()

function makeSectionTab(key: string): TabState {
  const type = key as TabType
  return { id: `view:${key}`, type, title: SECTION_TITLES[key] ?? key, searchSeed: '' }
}

function pushHistory(id: string): void {
  if (!id) return
  historyStack.value.push(id)
  if (historyStack.value.length > 60) historyStack.value.shift()
}

function activate(id: string): void {
  if (id === activeId.value) return
  if (!tabs.value.some((t) => t.id === id)) return
  pushHistory(activeId.value)
  activeId.value = id
  mounted[id] = true
}

function addTab(tab: TabState): void {
  tabs.value.push(tab)
  if (tabs.value.length > MAX_TABS) {
    const idx = tabs.value.findIndex((t) => t.id !== tab.id && t.id !== activeId.value)
    if (idx >= 0) tabs.value.splice(idx, 1)
  }
  pushHistory(activeId.value)
  activeId.value = tab.id
  mounted[tab.id] = true
}

function openSection(key: string): void {
  if (key === 'search') {
    const existing = tabs.value.find((t) => t.type === 'search')
    if (existing) {
      activate(existing.id)
      return
    }
    addTab({ id: nextId('search'), type: 'search', title: '搜索', searchSeed: '' })
    return
  }
  const id = `view:${key}`
  if (tabs.value.some((t) => t.id === id)) {
    activate(id)
    return
  }
  addTab(makeSectionTab(key))
}

function closeTab(id: string, preferredNext?: string): void {
  const idx = tabs.value.findIndex((t) => t.id === id)
  if (idx < 0) return
  const wasActive = activeId.value === id
  tabs.value.splice(idx, 1)
  delete mounted[id]
  historyStack.value = historyStack.value.filter((x) => x !== id)
  if (tabs.value.length === 0) {
    const tab = makeSectionTab('discover')
    tabs.value.push(tab)
    activeId.value = tab.id
    mounted[tab.id] = true
    return
  }
  if (wasActive) {
    const preferred =
      preferredNext && tabs.value.some((t) => t.id === preferredNext) ? preferredNext : null
    const nextId = preferred ?? tabs.value[Math.min(idx, tabs.value.length - 1)].id
    activeId.value = nextId
    mounted[nextId] = true
  }
}

/** 返回：优先回到上一个激活的标签，没有则切到相邻标签 */
function goBack(): void {
  while (historyStack.value.length > 0) {
    const prev = historyStack.value.pop() as string
    if (prev !== activeId.value && tabs.value.some((t) => t.id === prev)) {
      activeId.value = prev
      mounted[prev] = true
      return
    }
  }
  const idx = tabs.value.findIndex((t) => t.id === activeId.value)
  if (idx > 0) {
    const prev = tabs.value[idx - 1].id
    activeId.value = prev
    mounted[prev] = true
    return
  }
  if (idx >= 0 && tabs.value.length > 1) {
    const next = tabs.value[idx + 1].id
    activeId.value = next
    mounted[next] = true
    return
  }
  if (activeTab.value?.type !== 'discover') openSection('discover')
}

function openWork(work: WorkItem): void {
  const key = work.id || work.rj || work.title
  const existing = tabs.value.find(
    (t) =>
      t.type === 'detail' &&
      t.work &&
      (t.work.id || t.work.rj || t.work.title) === key
  )
  if (existing) {
    activate(existing.id)
    return
  }
  addTab({
    id: nextId('work'),
    type: 'detail',
    title: work.title || '作品详情',
    work
  })
}

function openPlaylist(playlist: PlaylistItem): void {
  const existing = tabs.value.find(
    (t) => t.type === 'playlist-detail' && t.playlist?.id === playlist.id
  )
  if (existing) {
    activate(existing.id)
    return
  }
  addTab({
    id: nextId('playlist'),
    type: 'playlist-detail',
    title: playlist.name || '播放列表',
    playlist
  })
}

function openNowPlaying(): void {
  const id = 'view:nowplaying'
  if (tabs.value.some((t) => t.id === id)) {
    activate(id)
    return
  }
  addTab({ id, type: 'nowplaying', title: '正在播放' })
}

function onNowPlayingBack(): void {
  const id = activeId.value
  const prev = [...historyStack.value]
    .reverse()
    .find((x) => x !== id && tabs.value.some((t) => t.id === x))
  closeTab(id, prev)
}

function onPlaylistDeleted(tab: TabState): void {
  const prev = [...historyStack.value]
    .reverse()
    .find((x) => x !== tab.id && tabs.value.some((t) => t.id === x))
  const target = prev ?? (tabs.value.some((t) => t.id === 'view:playlists') ? 'view:playlists' : undefined)
  closeTab(tab.id, target)
}

function navigate(key: string): void {
  openSection(key)
}

/** 搜索标签标题：把 $标签:xx$ 这类变量语法转成更友好的展示文案 */
function searchTitle(seed: string): string {
  const kw = (seed ?? '').trim()
  if (!kw) return '搜索'
  const m = kw.match(/^\$(标签|tags?|社团|圈|circles?|声优|vas?|cv)[:：]([\s\S]+)\$$/i)
  if (m) {
    const raw = m[1].toLowerCase()
    const label = raw.startsWith('tag')
      ? '标签'
      : raw.startsWith('circle') || raw === '圈'
        ? '社团'
        : '声优'
    return `搜索·${label}：${m[2].trim()}`
  }
  return `搜索：${kw}`
}

function goSearch(keyword: string): void {
  const kw = (keyword ?? '').trim()
  if (!kw) {
    openSection('search')
    return
  }
  const existing = tabs.value.find((t) => t.type === 'search' && t.searchSeed === kw)
  if (existing) {
    activate(existing.id)
    return
  }
  addTab({
    id: nextId('search'),
    type: 'search',
    title: searchTitle(kw),
    searchSeed: kw
  })
}

function onSearchQuery(tab: TabState, value: string): void {
  const kw = (value ?? '').trim()
  tab.searchSeed = kw
  tab.title = searchTitle(kw)
}

const { refreshSession } = useSession()
const player = usePlayer()
const ps = player.state
useAppBridge()

const miniMode = ref(false)
const alwaysOnTop = ref(false)

async function toggleMiniMode(): Promise<void> {
  const next = !miniMode.value
  try {
    await window.api.window.setMini(next)
    miniMode.value = next
    window.api.ui.setState('miniMode', next)
  } catch {
    // 忽略
  }
}

async function toggleAlwaysOnTop(): Promise<void> {
  const next = !alwaysOnTop.value
  try {
    alwaysOnTop.value = await window.api.window.setAlwaysOnTop(next)
    window.api.ui.setState('alwaysOnTop', alwaysOnTop.value)
  } catch {
    // 忽略
  }
}

/* ---------- 登录过期 / 网络异常全局提示 ---------- */
interface ApiAlert {
  message: string
  auth: boolean
  network: boolean
  /** 是否与 aria2 / 下载相关 */
  download: boolean
}
const apiAlert = ref<ApiAlert | null>(null)
let apiAlertTimer: ReturnType<typeof setTimeout> | undefined
/** 本次运行期内是否已静默全局提示（重启软件后自动恢复） */
const apiAlertMuted = ref(false)

function onApiError(detail: { message: string; auth: boolean; network: boolean }): void {
  if (!detail?.message) return
  // 登录过期较重要，不受“本次不再显示”影响；网络和下载提示可被静默
  const auth = !!detail.auth
  if (apiAlertMuted.value && !auth) return
  const download = /aria2|motrix|下载|RPC/i.test(detail.message)
  apiAlert.value = {
    message: detail.message,
    auth,
    network: !!detail.network,
    download
  }
  if (apiAlertTimer) clearTimeout(apiAlertTimer)
  apiAlertTimer = setTimeout(() => {
    apiAlert.value = null
  }, 9000)
  if (auth) void refreshSession()
}

function closeApiAlert(): void {
  apiAlert.value = null
  if (apiAlertTimer) clearTimeout(apiAlertTimer)
}

/** 本次运行期内不再显示全局提示，重启软件后自动恢复 */
function muteApiAlert(): void {
  apiAlertMuted.value = true
  closeApiAlert()
}

function goSettingsFromAlert(): void {
  closeApiAlert()
  navigate('settings')
}

/** 网络/aria2 连接异常时跳到下载页，在那里可以检查 aria2 配置与连接 */
function goDownloadsFromAlert(): void {
  closeApiAlert()
  navigate('downloads')
}

/* ---------- 更新说明弹窗 ---------- */
interface UpdateDialogState {
  open: boolean
  mode: 'available' | 'installed'
  version: string
  currentVersion: string
  notes: string
  downloading: boolean
  progress: number
  speed: number
  stalled: boolean
  downloaded: boolean
  skipCount: number
  error: string
}
const updateDialog = reactive<UpdateDialogState>({
  open: false,
  mode: 'available',
  version: '',
  currentVersion: '',
  notes: '',
  downloading: false,
  progress: 0,
  speed: 0,
  stalled: false,
  downloaded: false,
  skipCount: 0,
  error: ''
})
let offUpdaterStatus: (() => void) | undefined

function applyUpdaterStatus(s: UpdaterStatus): void {
  if (!updateDialog.open || updateDialog.mode !== 'available') return
  if (s.version && updateDialog.version && s.version !== updateDialog.version) return
  updateDialog.currentVersion = s.currentVersion
  updateDialog.notes = s.releaseNotes || updateDialog.notes
  updateDialog.downloading = s.downloading
  updateDialog.progress = s.progress
  updateDialog.speed = s.speed || 0
  updateDialog.stalled = !!s.stalled
  updateDialog.downloaded = s.downloaded
  // 下载失败或超时：显示错误并允许直接重试，不再停在“下载中 0%”
  updateDialog.error = s.error || ''
}

async function openUpdateDialogFromStatus(): Promise<void> {
  try {
    const s = await window.api.updater.status()
    if (!s.available || !s.version) return
    const attempt = window.api.ui.getState<{ version?: string; count?: number }>('skipAttempt')
    const skipCount = attempt?.version === s.version ? (attempt.count ?? 0) : 0
    Object.assign(updateDialog, {
      open: true,
      mode: 'available',
      version: s.version,
      currentVersion: s.currentVersion,
      notes: s.releaseNotes || '',
      downloading: s.downloading,
      progress: s.progress,
      speed: s.speed || 0,
      stalled: !!s.stalled,
      downloaded: s.downloaded,
      skipCount,
      error: s.error || ''
    })
  } catch {
    // 忽略
  }
}

async function startUpdateFromDialog(): Promise<void> {
  if (updateDialog.downloading) return
  // 乐观更新：点一次就立刻显示下载条，进度由 updater:status 事件持续推送
  updateDialog.error = ''
  updateDialog.stalled = false
  updateDialog.speed = 0
  updateDialog.downloading = true
  updateDialog.progress = 0
  try {
    const s = await window.api.updater.download()
    // 只参考返回值里的终态/错误，不能用旧快照覆盖已到达的实时进度
    if (s && s.error) {
      updateDialog.error = s.error
      updateDialog.downloading = false
    } else if (s && s.downloaded) {
      updateDialog.downloading = false
      updateDialog.downloaded = true
      updateDialog.progress = 100
    }
  } catch (e) {
    updateDialog.downloading = false
    updateDialog.error = e instanceof Error ? e.message : String(e)
  }
}

/** 下载失败 / 长时间停滞后的重试：主进程会换一条线路重新下载 */
async function retryUpdateFromDialog(): Promise<void> {
  updateDialog.error = ''
  updateDialog.stalled = false
  updateDialog.speed = 0
  updateDialog.downloading = true
  updateDialog.progress = 0
  try {
    const s = await window.api.updater.retry()
    if (s && s.error) {
      updateDialog.error = s.error
      updateDialog.downloading = false
    } else if (s && s.downloaded) {
      updateDialog.downloading = false
      updateDialog.downloaded = true
      updateDialog.progress = 100
    }
  } catch (e) {
    updateDialog.downloading = false
    updateDialog.error = e instanceof Error ? e.message : String(e)
  }
}

async function skipUpdateFromDialog(): Promise<void> {
  const version = updateDialog.version
  if (!version) return
  try {
    const r = await window.api.updater.skip(version)
    // 第二次跳过后标记，下次检查更新不再提示；第一次只是关闭弹窗
    if (r?.marked) {
      updateDialog.skipCount = 0
    } else {
      updateDialog.skipCount = r?.count ?? updateDialog.skipCount + 1
    }
    updateDialog.open = false
  } catch {
    // 忽略
  }
}

async function installUpdateFromDialog(): Promise<void> {
  try {
    const res = await window.api.updater.install()
    if (res && !res.ok) {
      updateDialog.error = res.message || '启动安装失败，请稍后重试'
    }
  } catch (e) {
    updateDialog.error = e instanceof Error ? e.message : String(e)
  }
}

async function showUpdateLogIfNeeded(): Promise<void> {
  try {
    const s = await window.api.updater.status()
    const logVersion = window.api.ui.getState<string>('updateLogVersion')
    const seen = window.api.ui.getState<string>('lastSeenVersion')
    if (!logVersion || logVersion !== s.currentVersion || seen === logVersion) return
    Object.assign(updateDialog, {
      open: true,
      mode: 'installed',
      version: logVersion,
      currentVersion: s.currentVersion,
      notes: window.api.ui.getState<string>('updateLogNotes') || '',
      downloading: false,
      progress: 0,
      downloaded: false
    })
    window.api.ui.setState('lastSeenVersion', logVersion)
  } catch {
    // 忽略
  }
}

/** 标签页快捷键：Ctrl+K 搜索、Ctrl+Tab / Ctrl+Shift+Tab 切换、Ctrl+W 关闭 */
function onKeydown(e: KeyboardEvent): void {
  const target = e.target as HTMLElement | null
  const typing =
    !!target &&
    (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A'].includes(target.tagName) ||
      target.isContentEditable ||
      !!target.closest('[role="button"], [contenteditable="true"]'))
  // 弹窗打开时不让全局空格 / 方向键触发播放控制，避免误触按钮或长按连续切换
  const modalOpen = !!document.querySelector(
    '[role="dialog"], .add-mask, .stuck-mask, .guide-mask, .update-mask, .mask, .modal-mask, .note-mask'
  )
  if (!typing && !modalOpen && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (e.code === 'Space') {
      e.preventDefault()
      player.togglePlay()
      return
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      player.seek(ps.currentTime + 5)
      return
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      player.seek(ps.currentTime - 5)
      return
    }
  }
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return
  const key = e.key.toLowerCase()
  if (key === 'k') {
    e.preventDefault()
    openSection('search')
    return
  }
  if (e.key === 'Tab') {
    e.preventDefault()
    if (tabs.value.length < 2) return
    const idx = tabs.value.findIndex((t) => t.id === activeId.value)
    if (idx < 0) return
    const step = e.shiftKey ? -1 : 1
    const next = tabs.value[(idx + step + tabs.value.length) % tabs.value.length]
    activate(next.id)
    return
  }
  if (key === 'w' && tabs.value.length > 1) {
    e.preventDefault()
    closeTab(activeId.value)
  }
}

let offApiError: (() => void) | undefined

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  offApiError = window.api.app.onApiError(onApiError)
  offUpdaterStatus = window.api.updater.onStatus(applyUpdaterStatus)
  miniMode.value = !!window.api.ui.getState('miniMode')
  alwaysOnTop.value = !!window.api.ui.getState('alwaysOnTop')
  // 上次以迷你模式退出时，启动时也要把窗口尺寸同步为迷你尺寸
  if (miniMode.value) void window.api.window.setMini(true)
  if (alwaysOnTop.value) void window.api.window.setAlwaysOnTop(true)
  void refreshSession()
  void showUpdateLogIfNeeded()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  offApiError?.()
  offUpdaterStatus?.()
  if (apiAlertTimer) clearTimeout(apiAlertTimer)
})
</script>

<template>
  <div class="app-shell" :class="{ mini: miniMode }">
    <div class="aurora" aria-hidden="true"></div>
    <AppTitleBar
      :always-on-top="alwaysOnTop"
      @toggle-always-on-top="toggleAlwaysOnTop"
    />
    <div class="app-body">
      <AppSidebar
        :active="sidebarActive"
        @navigate="navigate"
        @open-update="openUpdateDialogFromStatus"
      />
      <section class="app-content">
        <div v-if="apiAlert" class="api-alert">
          <span class="api-alert-dot" :class="{ warn: apiAlert.network }"></span>
          <span class="api-alert-msg">{{ apiAlert.message }}</span>
          <button v-if="apiAlert.auth" type="button" class="api-alert-btn" @click="goSettingsFromAlert">
            去登录
          </button>
          <button v-else-if="apiAlert.download" type="button" class="api-alert-btn" @click="goDownloadsFromAlert">
            检查下载设置
          </button>
          <button v-else-if="apiAlert.network" type="button" class="api-alert-btn" @click="goSettingsFromAlert">
            检查设置
          </button>
          <button
            v-if="!apiAlert.auth"
            type="button"
            class="api-alert-mute"
            title="本次运行期内不再显示，重启软件后恢复"
            @click="muteApiAlert"
          >
            本次不再显示
          </button>
          <button type="button" class="api-alert-x" title="关闭" @click="closeApiAlert">×</button>
        </div>
        <AppTabs
          :tabs="tabs"
          :active-id="activeId"
          @select="activate"
          @close="closeTab"
        />
        <div class="tab-panes">
          <template v-for="tab in tabs" :key="tab.id">
            <div v-if="mounted[tab.id]" v-show="tab.id === activeId" class="tab-pane">
              <DiscoverView
                v-if="tab.type === 'discover'"
                @navigate="navigate"
                @open="openWork"
              />
              <SearchView
                v-else-if="tab.type === 'search'"
                :initial-query="tab.searchSeed ?? ''"
                @open="openWork"
                @query="onSearchQuery(tab, $event)"
              />
              <CategoriesView v-else-if="tab.type === 'tags'" @search="goSearch" />
              <FavoritesView
                v-else-if="tab.type === 'star'"
                @open="openWork"
                @navigate="navigate"
              />
              <HistoryView v-else-if="tab.type === 'history'" @open="openWork" />
              <StatsView v-else-if="tab.type === 'stats'" />
              <DownloadView v-else-if="tab.type === 'downloads'" @navigate="navigate" />
              <LocalSubtitlesView
                v-else-if="tab.type === 'subtitles'"
                @navigate="navigate"
              />
              <LocalLibraryView
                v-else-if="tab.type === 'local-library'"
                @navigate="navigate"
              />
              <DetailView
                v-else-if="tab.type === 'detail' && tab.work"
                :key="tab.id"
                :work="tab.work"
                @back="goBack"
                @search="goSearch"
                @open-playlist="openPlaylist"
                @open-work="openWork"
              />
              <PlaylistsView
                v-else-if="tab.type === 'playlists'"
                @navigate="navigate"
                @open="openPlaylist"
              />
              <PlaylistDetailView
                v-else-if="tab.type === 'playlist-detail' && tab.playlist"
                :key="tab.id"
                :playlist="tab.playlist"
                @back="goBack"
                @deleted="onPlaylistDeleted(tab)"
                @open="openWork"
              />
              <NowPlayingView
                v-else-if="tab.type === 'nowplaying'"
                @back="onNowPlayingBack"
              />
              <SettingsView v-else-if="tab.type === 'settings'" />
            </div>
          </template>
        </div>
        <PlayerBar
          :mini="miniMode"
          :always-on-top="alwaysOnTop"
          @open-nowplaying="openNowPlaying"
          @toggle-mini="toggleMiniMode"
          @toggle-always-on-top="toggleAlwaysOnTop"
        />
      </section>
    </div>
    <UpdateDialog
      :open="updateDialog.open"
      :mode="updateDialog.mode"
      :version="updateDialog.version"
      :current-version="updateDialog.currentVersion"
      :notes="updateDialog.notes"
      :downloading="updateDialog.downloading"
      :progress="updateDialog.progress"
      :speed="updateDialog.speed"
      :stalled="updateDialog.stalled"
      :downloaded="updateDialog.downloaded"
      :skip-count="updateDialog.skipCount"
      :error="updateDialog.error"
      @close="updateDialog.open = false"
      @update="startUpdateFromDialog"
      @retry="retryUpdateFromDialog"
      @skip="skipUpdateFromDialog"
      @install="installUpdateFromDialog"
    />
    <ProxyGuideDialog />
    <LoadStuckDialog @open-settings="navigate('settings')" />
    <AppToast :text="copyToastText" />
  </div>
</template>

<style scoped>
.app-shell {
  position: relative;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  overflow: hidden;
}
.app-shell.mini .app-body > .sidebar,
.app-shell.mini .app-content > .api-alert,
.app-shell.mini .app-content > .tabs-bar,
.app-shell.mini .app-content > .tab-panes {
  display: none;
}
.app-shell.mini .app-content > .player {
  flex: 1;
  margin: 8px 12px 12px;
}
.aurora {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(900px 520px at 12% 8%, rgba(27, 43, 77, 0.85) 0%, transparent 60%),
    radial-gradient(760px 520px at 88% 18%, rgba(44, 33, 71, 0.8) 0%, transparent 62%),
    radial-gradient(820px 600px at 55% 100%, rgba(16, 52, 58, 0.7) 0%, transparent 60%),
    radial-gradient(420px 300px at 70% 55%, rgba(138, 180, 255, 0.1), transparent 70%),
    var(--bg);
}
.app-body {
  position: relative;
  z-index: 1;
  flex: 1;
  min-height: 0;
  display: flex;
}
.app-content {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.api-alert {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 9px;
  margin: 8px 14px 0;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid rgba(255, 190, 100, 0.28);
  background: rgba(255, 190, 100, 0.09);
  color: var(--text);
  font-size: 11.5px;
  z-index: 25;
}
.api-alert-dot {
  width: 7px;
  height: 7px;
  flex: 0 0 7px;
  border-radius: 50%;
  background: var(--accent);
}
.api-alert-dot.warn {
  background: #ffbe64;
}
.api-alert-msg {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.api-alert-btn {
  flex: 0 0 auto;
  height: 24px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid rgba(138, 180, 255, 0.35);
  background: rgba(138, 180, 255, 0.12);
  color: var(--accent-strong);
  font-size: 11px;
  cursor: pointer;
}
.api-alert-mute {
  flex: 0 0 auto;
  height: 24px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: transparent;
  color: var(--text-3);
  font-size: 11px;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s;
}
.api-alert-mute:hover {
  color: var(--text-2);
  border-color: rgba(255, 255, 255, 0.25);
}
.api-alert-x {
  flex: 0 0 auto;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--text-3);
  font-size: 15px;
  line-height: 20px;
  cursor: pointer;
}
.api-alert-x:hover {
  color: var(--text);
  background: rgba(255, 255, 255, 0.07);
}
.tab-panes {
  flex: 1;
  min-height: 0;
  display: flex;
  position: relative;
}
.tab-pane {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
</style>
