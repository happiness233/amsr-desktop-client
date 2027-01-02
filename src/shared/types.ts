/** 全局快捷键（Electron accelerator 写法，例如 Ctrl+Alt+Space） */
export interface ShortcutsConfig {
  /** 播放 / 暂停 */
  togglePlay: string
  /** 上一首 */
  prev: string
  /** 下一首 */
  next: string
  /** 桌面歌词开关 */
  toggleLyric: string
  /** 显示 / 隐藏主窗口 */
  toggleWindow: string
}

export interface ShortcutFailure {
  action: keyof ShortcutsConfig
  label: string
  accelerator: string
}

export interface ShortcutApplyResult extends Result {
  failed?: ShortcutFailure[]
}

export interface AppConfig {
  /** 服务器 API 基址，例如 https://api.example.com */
  host: string
  /** 域名模式：single 单域名 / multi 多域名（逐个验证，自动选用可用的） */
  hostMode: 'single' | 'multi'
  /** 多域名候选列表（multi 模式使用） */
  apiHosts: string[]
  /** 登录后保存的 Token */
  token: string
  /** 各域名对应的 Token：切换域名时优先使用该域名已保存的 Token，无需重新登录 */
  hostTokens: Record<string, string>
  /** 非私人模式：隐藏封面、标签与名称 */
  nonPrivate: boolean
  /** 本地字幕根文件夹（每个作品一个子文件夹） */
  lrcFolder: string
  /** 本地字幕压缩包文件夹（每个作品一个 zip） */
  lrcZipFolder: string
  /** aria2 RPC 地址 */
  aria2Url: string
  /** aria2 RPC 密钥 */
  aria2Secret: string
  /** 下载保存目录 */
  downloadDir: string
  /** 作品黑名单（RJ 号或内部 id） */
  blackWorks: string[]
  /** 标签黑名单 */
  blackTags: string[]
  /** 关闭主窗口时最小化到系统托盘 */
  closeToTray: boolean
  /** 是否启用 GPU 硬件加速（打包版重启后生效） */
  gpuAcceleration: boolean
  /** 更新源地址（本地 / 局域网静态目录或公网 HTTPS 地址） */
  updateUrl: string
  /**
   * 网络代理策略：
   * auto = 先直连、失败后走系统代理（推荐）
   * direct = 始终直连
   * system = 始终使用系统代理（自动获取 VPN / 系统设置）
   * manual = 使用手动指定的代理地址
   */
  proxyMode: 'auto' | 'direct' | 'system' | 'manual'
  /** 手动代理地址，例如 http://127.0.0.1:7890 */
  proxyUrl: string
  /** 是否已显示过首次启动的代理说明 */
  proxyGuideShown: boolean
  /** 歌词当前行高亮颜色（#rrggbb） */
  lyricColor: string
  /** 歌词下一行颜色（#rrggbb） */
  lyricNextColor: string
  /** 桌面歌词窗口宽度 */
  lyricWindowWidth: number
  /** 桌面歌词窗口高度 */
  lyricWindowHeight: number
  /** 桌面歌词背景透明度 0-100（0 全透明，100 不透明） */
  lyricBgOpacity: number
  /** 桌面歌词字号（px），固定不随窗口缩放，12-48 */
  lyricFontSize: number
  /** 点击播放时自动显示桌面歌词 */
  lyricAutoShow: boolean
  /** 全局快捷键 */
  shortcuts: ShortcutsConfig
}

/** 歌词配色（广播给桌面歌词 / 应用内歌词） */
export interface LyricStyle {
  color: string
  nextColor: string
  /** 背景透明度 0-100 */
  bgOpacity: number
  /** 歌词字号（px），固定不随窗口缩放，12-48 */
  fontSize: number
}

export interface LoginParam {
  host: string
  /** 多域名候选；传入时逐个尝试登录，取第一个成功者 */
  hosts?: string[]
  name: string
  password: string
}

export interface UserInfo {
  id?: string
  name?: string
  loggedIn?: boolean
  [key: string]: unknown
}

export interface Result {
  ok: boolean
  message: string
  /** 可选错误码，例如 AUTH_EXPIRED */
  code?: string
}

/** aria2 / Motrix 下载任务 */
export interface Aria2Task {
  gid: string
  name: string
  status: string
  totalLength: number
  completedLength: number
  downloadSpeed: number
  connections: number
  errorCode: string
  errorMessage: string
  files: string[]
}

export interface Aria2TasksData {
  active: Aria2Task[]
  waiting: Aria2Task[]
  stopped: Aria2Task[]
  downloadSpeed: number
  numActive: number
  numWaiting: number
  numStopped: number
}

export interface Aria2TasksResult extends Result {
  data?: Aria2TasksData
}

export interface LoginResult extends Result {
  token?: string
}

export interface CheckResult extends Result {
  loggedIn: boolean
  user?: UserInfo | null
  /** Token 过期时间（毫秒时间戳），无法解析时为 null */
  expiresAt?: number | null
}

/** 切换域名结果：保留登录态，无需重新登录 */
export interface SwitchHostResult extends Result {
  host: string
  hasToken: boolean
  /** 是否换了账号对应的 Token（用于决定是否清空按账号缓存） */
  changedToken: boolean
}

/** 单个服务器节点的测速结果 */
export interface HostSpeedResult {
  host: string
  ok: boolean
  ms: number
  message: string
}

/** 同一作品的语言版本信息（来自接口 language_editions） */
export interface LanguageEdition {
  lang: string
  label: string
  workno: string
  /** 同一作品各语言版本共享的 edition_id，用于精确识别同源作品 */
  editionId: number
}

/** 收藏 / 播放列表中与当前作品同源的其他语言版本 */
export interface SameEditionMatch {
  work: WorkItem
  edition: string
  inFavorites: boolean
  playlistNames: string[]
}

export interface WorkItem {
  /** 接口内部作品 id（音轨接口需要用它） */
  id: string
  /** 展示用作品编号，例如 RJ01683351 */
  rj: string
  title: string
  circle: string
  cover: string
  mainCover: string
  tags: string[]
  vas: string[]
  hasSubtitle: boolean
  nsfw: boolean
  dlCount: string
  rate: number
  release: string
  price: number
  languageEditions: LanguageEdition[]
  /** 当前账号对该作品的评分（1-5），未收藏为 null */
  userRating: number | null
  /** 作品总时长（秒），部分列表接口直接返回 */
  duration?: number
  /** 年龄分级原始文案，如 general / r15 / adult */
  ageCategory?: string
  /** 参与评分人数 */
  rateCount?: number
  /** 评论数量 */
  reviewCount?: number
  /** 在指定播放列表中的加入状态（列表请求带 withPlaylists 时返回） */
  playlistStatus?: Record<string, boolean>
  /** 该作品自身的语言代码，如 JPN / CHI_HANS / CHI_HANT / KO_KR */
  lang?: string
}

export interface CategoryItem {
  id: string
  name: string
  count: number
}

export interface IdsResult extends Result {
  data?: string[]
}

export type CategoryKind = 'tags' | 'circles' | 'vas'

export interface CategoriesResult extends Result {
  data?: CategoryItem[]
}

export interface PlaylistCreateParam {
  name: string
  description: string
  privacy: number
  works?: string[]
}

export interface PlaylistUpdateParam {
  id: string
  name: string
  description: string
  privacy: number
}

export interface TrackItem {
  key: string
  title: string
  duration: number
  streamUrl: string
  lowUrl: string
  downloadUrl: string
  subtitleUrl: string
  /** 是否为视频文件（可由视频画面或外部播放器播放） */
  isVideo: boolean
  /** 只有下载地址、没有在线流，必须先下载到本地才能播放 */
  needsDownload: boolean
}

export interface TrackGroup {
  key: string
  label: string
  tracks: TrackItem[]
}

export interface TracksData {
  groups: TrackGroup[]
  total: number
}

export interface TracksResult extends Result {
  data?: TracksData
}

/** 作品音轨总时长（本地缓存，作品列表接口不返回） */
export interface WorkDuration {
  total: number
  tracks: number
  updatedAt: number
  /** 算法版本：2 = 只算单个代表分组；旧值视为失效 */
  v?: number
}

/** 发现 / 搜索的字幕筛选：全部 / 仅带字幕 / 仅不带字幕 */
export type SubtitleFilter = 'all' | 'yes' | 'no'

export interface WorksQuery {
  page?: number
  pageSize?: number
  order?: string
  sort?: 'asc' | 'desc'
  /** 不传时默认 'all' */
  subtitleFilter?: SubtitleFilter
  /** 需要一并返回加入状态的播放列表 UUID 列表 */
  withPlaylists?: string[]
}

export interface WorksListData {
  works: WorkItem[]
  page: number
  pageSize: number
  totalCount: number
}

export interface WorksListResult extends Result {
  data?: WorksListData
}

export interface PlaylistItem {
  id: string
  name: string
  description: string
  worksCount: number
  cover: string
  userName: string
  privacy: number
  updatedAt: string
  createdAt: string
  playbackCount: number
  locale: string
  /** 当前作品是否已加入该列表（仅 get-work-exist-status 接口返回） */
  exist?: boolean
}

export interface PlaylistListData {
  playlists: PlaylistItem[]
  totalCount: number
}

export interface PlaylistListResult extends Result {
  data?: PlaylistListData
}

export interface SubtitleResult extends Result {
  data?: { content: string; source?: string; fileName?: string }
}

/** 本机保存的收藏备注与评分 */
export interface WorkNote {
  text: string
  rating: number | null
  updatedAt: number
}

export interface HistoryItem {
  work: WorkItem
  playedAt: number
  trackTitle: string
  /** 播放的音轨 key（用于从历史精确续播） */
  trackKey?: string
  /** 音轨所在分组 key 与显示名 */
  groupKey?: string
  groupLabel?: string
  /** 音轨在该分组内的下标 */
  trackIndex?: number
}

export interface HistoryResult extends Result {
  data?: HistoryItem[]
}

export interface DialogResult extends Result {
  canceled: boolean
  path: string
}

/** 推送到桌面歌词窗口的数据 */
export interface DesktopLyricPayload {
  current: string
  next: string
  hint: string
  /** 当前是否在播放，用于歌词窗播放/暂停按钮图标 */
  playing: boolean
}

export interface LyricWindowState {
  visible: boolean
  locked: boolean
  /** 当前用于解锁 / 开关桌面歌词的全局快捷键（随设置实时变化） */
  unlockShortcut?: string
}

/** 本地字幕扫描结果条目（一个作品对应一个 zip 或子文件夹） */
export interface LocalSubtitleEntry {
  /** 目录名或 zip 文件名（不含扩展名） */
  name: string
  /** 归一化展示用 RJ 号 */
  rj: string
  source: 'zip' | 'folder'
  /** 该作品包含的字幕文件名（按名称排序） */
  files: string[]
}

export interface LocalSubtitlesData {
  entries: LocalSubtitleEntry[]
  zipFolder: string
  lrcFolder: string
  zipExists: boolean
  folderExists: boolean
}

export interface LocalSubtitlesResult extends Result {
  data?: LocalSubtitlesData
}

/** 本地曲库：按文件夹分组的离线音频 */
export interface LocalLibraryGroup {
  work: WorkItem
  label: string
  path: string
  tracks: TrackItem[]
  updatedAt: number
}

export interface LocalLibraryData {
  root: string
  exists: boolean
  groups: LocalLibraryGroup[]
  totalFiles: number
}

export interface LocalLibraryResult extends Result {
  data?: LocalLibraryData
}

/** 托盘 / 快捷键发送给渲染进程的命令 */
export type AppCommand =
  | 'toggle-play'
  | 'prev'
  | 'next'
  | 'toggle-nonprivate'

/** 渲染进程推送给托盘的状态摘要 */
export interface TrayStatePayload {
  playing: boolean
  hasTrack: boolean
  title: string
  artist: string
  nonPrivate: boolean
  lyricVisible: boolean
}

/** 音频媒体播放线路：direct = 直连，proxy = 走配置的代理 */
export type MediaRoute = 'direct' | 'proxy'

/** 播放前探测并应用媒体线路的结果 */
export interface MediaRouteChoice {
  route: MediaRoute
  ok: boolean
  cached: boolean
}

/** 音频源可访问性探测结果（用于卡顿提示弹窗） */
export interface MediaProbeInfo {
  direct: boolean
  proxy: boolean
  route: MediaRoute
  ok: boolean
  message: string
}

/** 自动更新状态（主进程 -> 侧边栏） */
export interface UpdaterStatus {
  checking: boolean
  available: boolean
  version: string | null
  downloading: boolean
  progress: number
  /** 已下载字节数 */
  transferred: number
  /** 总字节数（未知为 0） */
  total: number
  /** 当前下载速度（字节/秒） */
  speed: number
  /** 下载长时间无进度（正在自动切换线路重试） */
  stalled: boolean
  downloaded: boolean
  upToDate: boolean
  error: string
  currentVersion: string
  /** 更新日志（来自 latest.yml releaseNotes） */
  releaseNotes: string
}
