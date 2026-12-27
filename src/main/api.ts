import { net } from 'electron'
import { basename } from 'path'
import type {
  Aria2Task,
  Aria2TasksData,
  Aria2TasksResult,
  CategoriesResult,
  CategoryItem,
  CategoryKind,
  CheckResult,
  IdsResult,
  LoginParam,
  LoginResult,
  PlaylistCreateParam,
  PlaylistItem,
  PlaylistListResult,
  PlaylistUpdateParam,
  Result,
  SubtitleFilter,
  SubtitleResult,
  TrackGroup,
  TracksResult,
  TrackItem,
  HostSpeedResult,
  UserInfo,
  WorkItem,
  WorksListResult,
  WorksQuery
} from '../shared/types'
import { readConfig, saveConfig } from './config'
import { apiFetch } from './http'

// 目标站点请求统一走 apiFetch（按代理策略选择会话）：
// 直连优先、失败回退系统代理，或按用户设置使用固定代理。
// aria2 RPC 是本机地址，仍直接用 net.fetch 直连。

const USER_AGENT = 'Mozilla/4.0 (compatible; MSIE 6.0; Windows NT 5.1;SV1)'
const TIMEOUT_MS = 8000

export function normalizeHost(host: string): string {
  return (host ?? '').trim().replace(/\/+$/, '')
}

function baseHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    'Content-Type': 'application/json; charset=utf-8',
    'user-agent': USER_AGENT
  }
}

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  const text = await res.text()
  if (!text) return null
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    return null
  }
}

/** 把底层网络异常翻译成可读中文（不把 net::ERR_* 代码展示给用户） */
function errMessage(e: unknown): string {
  if (e instanceof Error) {
    const raw = e.message || e.name
    const netCode = raw.match(/net::ERR_[A-Z0-9_]+/)?.[0] ?? ''
    const hasCode = (re: RegExp): boolean => re.test(raw) || (!!netCode && re.test(netCode))
    if (e.name === 'TimeoutError' || e.name === 'AbortError' || hasCode(/TIMED_OUT|^Timeout/i) || /timeout/i.test(raw)) {
      return '连接超时'
    }
    if (hasCode(/ERR_PROXY|ERR_TUNNEL|SOCKS/i)) return '代理连接失败'
    if (hasCode(/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NAME_RESOLUTION_FAILED|ERR_NETWORK_CHANGED/i)) {
      return '网络不可用或域名解析失败'
    }
    if (
      hasCode(
        /ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED|ERR_EMPTY_RESPONSE|ERR_FAILED/i
      )
    ) {
      return '连接被中断或拒绝'
    }
    if (netCode) return '网络请求失败'
    return raw
  }
  return String(e)
}

/** 从各种错误返回体中提取可读提示（error / message / errors[].msg） */
function extractError(data: Record<string, unknown> | null): string | null {
  if (!data) return null
  if (typeof data.error === 'string' && data.error) return data.error
  if (typeof data.message === 'string' && data.message) return data.message
  const errors = data.errors
  if (Array.isArray(errors) && errors.length > 0) {
    const first = errors[0] as { msg?: unknown }
    if (typeof first?.msg === 'string' && first.msg) return first.msg
  }
  return null
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function normalizeWork(raw: Record<string, unknown>): WorkItem {
  const circle = raw.circle as { name?: unknown } | undefined
  const tagsRaw = Array.isArray(raw.tags) ? (raw.tags as Array<Record<string, unknown>>) : []
  const tags = tagsRaw
    .map((t) => asString(t.name))
    .filter(Boolean)
    .slice(0, 6)
  const vasRaw = Array.isArray(raw.vas) ? (raw.vas as Array<Record<string, unknown>>) : []
  const vas = vasRaw
    .map((v) => asString(v.name))
    .filter(Boolean)
    .slice(0, 6)
  const langsRaw = Array.isArray(raw.language_editions)
    ? (raw.language_editions as Array<Record<string, unknown>>)
    : []
  const languageEditions = langsRaw
    .map((l) => ({
      lang: asString(l.lang),
      label: asString(l.label),
      workno: asString(l.workno),
      editionId: Number(l.edition_id ?? 0) || 0
    }))
    .filter((l) => l.label || l.workno || l.editionId > 0)
  const rj =
    asString(raw.source_id) ||
    (raw.id != null ? `RJ${String(raw.id).padStart(8, '0')}` : '')
  const transInfo =
    raw.translation_info && typeof raw.translation_info === 'object' && !Array.isArray(raw.translation_info)
      ? (raw.translation_info as Record<string, unknown>)
      : null
  const attrLang = asString(raw.work_attributes)
    .split(',')
    .map((x) => x.trim())
    .find((x) => ['JPN', 'CHI_HANS', 'CHI_HANT', 'KO_KR', 'ENG'].includes(x))
  const ownLang = asString(transInfo?.lang) || attrLang || ''
  const playlistStatusRaw =
    raw.playlistStatus && typeof raw.playlistStatus === 'object' && !Array.isArray(raw.playlistStatus)
      ? (raw.playlistStatus as Record<string, unknown>)
      : null
  const playlistStatus: Record<string, boolean> = {}
  if (playlistStatusRaw) {
    for (const [k, v] of Object.entries(playlistStatusRaw)) {
      if (v === true || v === 1 || v === 'true') playlistStatus[k] = true
    }
  }
  return {
    id: raw.id != null ? String(raw.id) : '',
    rj,
    title: asString(raw.title),
    circle: asString(circle?.name),
    cover: asString(raw.thumbnailCoverUrl) || asString(raw.mainCoverUrl),
    mainCover: asString(raw.mainCoverUrl) || asString(raw.thumbnailCoverUrl),
    tags,
    vas,
    hasSubtitle: !!raw.has_subtitle,
    nsfw: !!raw.nsfw,
    dlCount: raw.dl_count != null ? String(raw.dl_count) : '',
    rate: Number(raw.rate_average_2dp ?? 0) || 0,
    release: asString(raw.release),
    price: Number(raw.price ?? 0) || 0,
    languageEditions,
    userRating:
      raw.userRating != null && Number(raw.userRating) > 0 ? Number(raw.userRating) : null,
    duration: Number(raw.duration ?? 0) || 0,
    ageCategory: asString(raw.age_category_string),
    rateCount: Number(raw.rate_count ?? 0) || 0,
    reviewCount: Number(raw.review_count ?? 0) || 0,
    playlistStatus: Object.keys(playlistStatus).length ? playlistStatus : undefined,
    lang: ownLang
  }
}

/** 按配置的黑名单过滤作品（作品 RJ/id 与标签） */
function filterBlacklisted(works: WorkItem[]): WorkItem[] {
  const cfg = readConfig()
  const bw = new Set((cfg.blackWorks || []).map((s) => s.trim().toUpperCase()).filter(Boolean))
  const bt = new Set((cfg.blackTags || []).map((s) => s.trim().toLowerCase()).filter(Boolean))
  if (bw.size === 0 && bt.size === 0) return works
  return works.filter((w) => {
    const rj = (w.rj || '').toUpperCase()
    const id = (w.id || '').toUpperCase()
    if ((rj && bw.has(rj)) || (id && bw.has(id))) return false
    if (bt.size > 0 && w.tags.some((t) => bt.has(t.toLowerCase()))) return false
    return true
  })
}

/** 视频文件扩展名。接口把视频也标成 audio，只能靠扩展名区分 */
const VIDEO_EXT_RE = /\.(mp4|mkv|avi|webm|mov|m4v|wmv|flv|ts)$/i

/** 判断一个音轨实际是否为视频文件 */
function isVideoTrack(name: string): boolean {
  return VIDEO_EXT_RE.test(name)
}

/** 去掉文件名末尾的常见音频 / 视频扩展名，用于展示 */
function stripMediaExt(name: string): string {
  return name.replace(/\.(wav|mp3|flac|m4a|aac|ogg|opus|wma|aiff?|mp4|mkv|avi|webm|mov|m4v|wmv|flv|ts)$/i, '')
}

interface RawTrackNode {
  type?: unknown
  title?: unknown
  children?: unknown
  duration?: unknown
  streamUrl?: unknown
  mediaStreamUrl?: unknown
  streamLowQualityUrl?: unknown
  mediaDownloadUrl?: unknown
  hash?: unknown
}

/**
 * 把 /api/tracks/{id} 返回的文件树展平成「按所在文件夹分组的音频列表」。
 * 同一文件夹下的 .vtt/.lrc 文本会按文件名匹配挂到对应音轨的 subtitleUrl 上。
 */
function buildTrackGroups(root: unknown): TrackGroup[] {
  const groups: TrackGroup[] = []
  // 全作品范围的字幕索引：某些分组文件夹（如 无SE）里没有字幕文件，可按同名回退匹配
  const globalSubs = new Map<string, string>()
  const collectSubs = (rawNodes: unknown): void => {
    if (!Array.isArray(rawNodes)) return
    for (const item of rawNodes) {
      if (!item || typeof item !== 'object') continue
      const n = item as RawTrackNode
      const type = asString(n.type)
      if (type === 'folder') {
        collectSubs(n.children)
      } else if (type === 'text') {
        const title = asString(n.title).toLowerCase()
        const url = asString(n.mediaStreamUrl)
        if (!title || !url) continue
        for (const ext of ['.vtt', '.lrc', '.srt']) {
          if (title.endsWith(ext)) {
            globalSubs.set(title.slice(0, -ext.length), url)
            break
          }
        }
      }
    }
  }
  collectSubs(root)

  const walk = (rawNodes: unknown, path: string[]): void => {
    let nodes: unknown[]
    if (Array.isArray(rawNodes)) nodes = rawNodes
    else if (rawNodes && typeof rawNodes === 'object') {
      const children = (rawNodes as { children?: unknown }).children
      nodes = Array.isArray(children) ? children : []
    } else nodes = []

    const audioNodes: RawTrackNode[] = []
    const textNodes: RawTrackNode[] = []
    const folders: Array<{ title: string; children: unknown }> = []

    for (const item of nodes) {
      if (!item || typeof item !== 'object') continue
      const n = item as RawTrackNode
      const type = asString(n.type)
      if (type === 'folder') {
        folders.push({ title: asString(n.title) || '文件夹', children: n.children })
      } else if (type === 'audio') {
        audioNodes.push(n)
      } else if (type === 'text') {
        textNodes.push(n)
      }
    }

    if (audioNodes.length > 0) {
      const subtitleByTitle = new Map<string, string>()
      for (const t of textNodes) {
        const title = asString(t.title)
        const url = asString(t.mediaStreamUrl)
        if (title && url) subtitleByTitle.set(title.toLowerCase(), url)
      }

      const tracks: TrackItem[] = audioNodes.map((n, i) => {
        const rawTitle = asString(n.title) || `音轨 ${i + 1}`
        let subtitleUrl = ''
        const lower = rawTitle.toLowerCase()
        for (const ext of ['.vtt', '.lrc', '.srt']) {
          const hit = subtitleByTitle.get(lower + ext)
          if (hit) {
            subtitleUrl = hit
            break
          }
        }
        if (!subtitleUrl) subtitleUrl = globalSubs.get(lower) || ''
        const streamUrl = asString(n.mediaStreamUrl) || asString(n.mediaDownloadUrl)
        const lowUrl = asString(n.streamLowQualityUrl)
        const downloadUrl = asString(n.mediaDownloadUrl)
        // 没有任何在线流（只有下载地址）时必须先下载；低质量流也算在线流
        const needsDownload = !asString(n.mediaStreamUrl) && !lowUrl && !!downloadUrl
        return {
          key: asString(n.hash) || `${path.join('/')}/${rawTitle}`,
          title: stripMediaExt(rawTitle),
          duration: Number(n.duration ?? 0) || 0,
          streamUrl,
          lowUrl,
          downloadUrl,
          subtitleUrl,
          isVideo: isVideoTrack(rawTitle),
          needsDownload
        }
      })

      groups.push({
        key: path.length ? path.join('/') : '__root__',
        label: path.length ? path.join(' · ') : '根目录',
        tracks
      })
    }

    for (const folder of folders) {
      walk(folder.children, [...path, folder.title])
    }
  }

  walk(root, [])
  // 路径层级浅的排前面，避免默认落到「WAV · 无SE」这类子文件夹
  groups.sort(
    (a, b) => a.key.length - b.key.length || a.label.localeCompare(b.label, 'zh-CN')
  )
  return groups
}

/** 获取作品的文件树并整理成可播放的音轨分组 */
export async function listTracks(workId: string): Promise<TracksResult> {
  const cfg = readConfig()
  const base = normalizeHost(cfg.host)
  if (!base || !cfg.token) return { ok: false, message: '请先在「设置」中登录' }
  const id = (workId ?? '').trim()
  if (!id) return { ok: false, message: '缺少作品 ID' }

  try {
    const res = await apiFetch(`${base}/api/tracks/${encodeURIComponent(id)}`, {
      method: 'GET',
      headers: baseHeaders(cfg.token),
      signal: AbortSignal.timeout(20000)
    })
    const text = await res.text()
    let parsed: unknown = null
    try {
      parsed = text ? JSON.parse(text) : null
    } catch {
      parsed = null
    }
    if (!res.ok) {
      const errObj =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? extractError(parsed as Record<string, unknown>)
          : null
      return { ok: false, message: errObj ?? `加载音轨失败（HTTP ${res.status}）` }
    }
    const groups = buildTrackGroups(parsed)
    const total = groups.reduce((sum, g) => sum + g.tracks.length, 0)
    if (total === 0) return { ok: false, message: '该作品没有可播放的音频文件' }
    return { ok: true, message: '', data: { groups, total } }
  } catch (e) {
    return { ok: false, message: `加载音轨失败：${errMessage(e)}` }
  }
}

/** 获取作品列表（/api/works），支持 全部 / 带字幕 / 不带字幕 筛选 */
export async function listWorks(query: WorksQuery): Promise<WorksListResult> {
  const ctx = authContext()
  if (!ctx) return { ok: false, message: '请先在「设置」中登录' }
  return fetchWorksFiltered(`${ctx.base}/api/works`, query ?? {}, ctx.token)
}

function normalizePlaylist(raw: Record<string, unknown>): PlaylistItem {
  return {
    id: asString(raw.id),
    name: asString(raw.name) || '未命名播放列表',
    description: asString(raw.description),
    worksCount: Number(raw.works_count ?? 0) || 0,
    cover: asString(raw.mainCoverUrl) || asString(raw.coverUrl),
    userName: asString(raw.user_name),
    privacy: Number(raw.privacy ?? 0) || 0,
    updatedAt: asString(raw.updated_at),
    createdAt: asString(raw.created_at),
    playbackCount: Number(raw.playback_count ?? 0) || 0,
    locale: asString(raw.locale),
    exist: raw.exist === true || raw.exist === 1
  }
}

/** 查询当前作品在「我的播放列表」里的加入状态（exist 字段） */
export async function getWorkPlaylistStatus(workId: string): Promise<PlaylistListResult> {
  const cfg = readConfig()
  const base = normalizeHost(cfg.host)
  if (!base || !cfg.token) return { ok: false, message: '请先在「设置」中登录' }
  const id = String(workId ?? '').trim()
  if (!id) return { ok: false, message: '作品 ID 无效' }

  const pageSize = 100
  const MAX_PAGES = 500
  const byId = new Map<string, PlaylistItem>()
  let totalCount = 0

  try {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const params = new URLSearchParams({
        version: '2',
        workID: id,
        page: String(page),
        pageSize: String(pageSize)
      })
      const res = await apiFetch(
        `${base}/api/playlist/get-work-exist-status-in-my-playlists?${params.toString()}`,
        {
          method: 'GET',
          headers: baseHeaders(cfg.token),
          signal: AbortSignal.timeout(15000)
        }
      )
      const data = await readJson(res)
      if (!res.ok) {
        return {
          ok: false,
          message: extractError(data) ?? `加载列表状态失败（HTTP ${res.status}）`
        }
      }
      const rawList = Array.isArray(data?.playlists)
        ? (data!.playlists as Array<Record<string, unknown>>)
        : []
      const pag = (data?.pagination ?? {}) as Record<string, unknown>
      const reportedTotal = Number(pag.totalCount ?? 0) || 0
      if (reportedTotal > 0) totalCount = reportedTotal

      for (const raw of rawList) {
        const item = normalizePlaylist(raw)
        byId.set(item.id || item.name, item)
      }

      if (rawList.length === 0) break
      if (rawList.length < pageSize) break
      if (totalCount > 0 && page * pageSize >= totalCount) break
    }

    const playlists = Array.from(byId.values())
    return {
      ok: true,
      message: '',
      data: { playlists, totalCount: Math.max(totalCount, playlists.length) }
    }
  } catch (e) {
    return { ok: false, message: `加载列表状态失败：${errMessage(e)}` }
  }
}

/**
 * 获取当前账号的全部播放列表。
 * 接口每页最多接受 100 条，这里会循环翻页直到取完为止，不对数量做任何截断。
 */
export async function listPlaylists(): Promise<PlaylistListResult> {
  const cfg = readConfig()
  const base = normalizeHost(cfg.host)
  if (!base || !cfg.token) return { ok: false, message: '请先在「设置」中登录' }

  const pageSize = 100
  const MAX_PAGES = 500
  const byId = new Map<string, PlaylistItem>()
  let totalCount = 0

  try {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
        filterBy: 'all'
      })
      const res = await apiFetch(`${base}/api/playlist/get-playlists?${params.toString()}`, {
        method: 'GET',
        headers: baseHeaders(cfg.token),
        signal: AbortSignal.timeout(15000)
      })
      const data = await readJson(res)
      if (!res.ok) {
        return {
          ok: false,
          message: extractError(data) ?? `加载播放列表失败（HTTP ${res.status}）`
        }
      }
      const rawList = Array.isArray(data?.playlists)
        ? (data!.playlists as Array<Record<string, unknown>>)
        : []
      const pag = (data?.pagination ?? {}) as Record<string, unknown>
      const reportedTotal = Number(pag.totalCount ?? 0) || 0
      if (reportedTotal > 0) totalCount = reportedTotal

      for (const raw of rawList) {
        const item = normalizePlaylist(raw)
        byId.set(item.id || item.name, item)
      }

      if (rawList.length === 0) break
      if (rawList.length < pageSize) break
      if (totalCount > 0 && page * pageSize >= totalCount) break
    }

    const playlists = Array.from(byId.values())
    return {
      ok: true,
      message: '',
      data: { playlists, totalCount: Math.max(totalCount, playlists.length) }
    }
  } catch (e) {
    return { ok: false, message: `加载播放列表失败：${errMessage(e)}` }
  }
}

/** 获取线上字幕文本（VTT/LRC/SRT 等），限制为 http/https 地址 */
export async function getSubtitle(url: string): Promise<SubtitleResult> {
  const target = (url ?? '').trim()
  if (!/^https?:\/\//i.test(target)) return { ok: false, message: '字幕地址无效' }
  const cfg = readConfig()
  const base = normalizeHost(cfg.host)
  // 只在同源于已配置的 API 时带上 Token，避免把凭据发给第三方域名
  const sameOrigin = !!base && target.startsWith(base + '/')
  const headers: Record<string, string> = sameOrigin
    ? baseHeaders(cfg.token)
    : { Accept: 'text/plain, */*', 'user-agent': USER_AGENT }
  try {
    const res = await apiFetch(target, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(15000)
    })
    const text = await res.text()
    if (!res.ok) return { ok: false, message: `字幕加载失败（HTTP ${res.status}）` }
    if (text.length > 4_000_000) return { ok: false, message: '字幕文件过大' }
    return { ok: true, message: '', data: { content: text } }
  } catch (e) {
    return { ok: false, message: `字幕加载失败：${errMessage(e)}` }
  }
}

function authContext(): { base: string; token: string } | null {
  const cfg = readConfig()
  const base = normalizeHost(cfg.host)
  if (!base || !cfg.token) return null
  return { base, token: cfg.token }
}

function worksQueryParams(
  query: WorksQuery,
  subtitle: '0' | '1' = '0',
  override?: { page?: number; pageSize?: number }
): URLSearchParams {
  const params = new URLSearchParams({
    order: query.order || 'release',
    sort: query.sort === 'asc' ? 'asc' : 'desc',
    page: String(Math.max(1, Number(override?.page ?? query.page) || 1)),
    pageSize: String(Math.min(48, Math.max(1, Number(override?.pageSize ?? query.pageSize) || 20))),
    subtitle,
    includeTranslationWorks: 'true'
  })
  // 请求同时返回作品在指定歌单中的加入状态（playlistStatus 字段）
  if (Array.isArray(query.withPlaylists)) {
    for (const id of query.withPlaylists.slice(0, 12)) {
      const v = String(id ?? '').trim()
      if (v) params.append('withPlaylistStatus[]', v)
    }
  }
  return params
}

function subtitleFilterOf(query: WorksQuery): SubtitleFilter {
  return query.subtitleFilter === 'yes' || query.subtitleFilter === 'no' ? query.subtitleFilter : 'all'
}

/** 把界面使用的中文搜索变量（$标签:xx$ / $社团:xx$ / $声优:xx$）转换为服务端语法，并兼容英文写法 */
export function normalizeSearchKeyword(keyword: string): string {
  return (keyword ?? '')
    .replace(/\$(?:标签|tags?)[:：]/gi, '$tag:')
    .replace(/\$(?:社团|圈|circles?)[:：]/gi, '$circle:')
    .replace(/\$(?:声优|cv|vas?)[:：]/gi, '$va:')
}

async function fetchWorksFiltered(
  urlBase: string,
  query: WorksQuery,
  token: string
): Promise<WorksListResult> {
  const filter = subtitleFilterOf(query)
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = Math.min(48, Math.max(1, Number(query.pageSize) || 20))

  if (filter === 'no') {
    return fetchNoSubtitleWorks(urlBase, query, page, pageSize, token)
  }

  const params = worksQueryParams(query, filter === 'yes' ? '1' : '0', { page, pageSize })
  return fetchWorksList(`${urlBase}?${params.toString()}`, page, pageSize, token)
}

interface NoSubtitleCacheEntry {
  raw: WorkItem[]
  nextRawPage: number
  done: boolean
  totalAll: number
  totalYes: number | null
  at: number
}

const noSubtitleCache = new Map<string, NoSubtitleCacheEntry>()

/**
 * 「不带字幕」筛选：服务端 subtitle 只接受 0（全部）/ 1（仅带字幕），
 * 因此按「全部」分页拉取后本地过滤 !hasSubtitle，并按展示页大小分页；
 * 无字幕总数 = 全部总数 - 带字幕总数。结果按查询条件短暂缓存。
 */
async function fetchNoSubtitleWorks(
  urlBase: string,
  query: WorksQuery,
  page: number,
  pageSize: number,
  token: string
): Promise<WorksListResult> {
  const order = query.order || 'release'
  const sort = query.sort === 'asc' ? 'asc' : 'desc'
  const key = `${urlBase}|${order}|${sort}`
  const now = Date.now()
  for (const [k, v] of noSubtitleCache) {
    if (now - v.at > 120000) noSubtitleCache.delete(k)
  }
  let cache = noSubtitleCache.get(key)
  if (!cache) {
    cache = { raw: [], nextRawPage: 1, done: false, totalAll: 0, totalYes: null, at: now }
    noSubtitleCache.set(key, cache)
    if (noSubtitleCache.size > 8) {
      const first = noSubtitleCache.keys().next().value
      if (first && first !== key) noSubtitleCache.delete(first)
    }
  }

  const rawPageSize = 48
  const rawNoSubCount = (): number => cache!.raw.reduce((n, w) => n + (w.hasSubtitle ? 0 : 1), 0)

  try {
    while (!cache.done && rawNoSubCount() < page * pageSize) {
      const params = worksQueryParams(query, '0', { page: cache.nextRawPage, pageSize: rawPageSize })
      const res = await apiFetch(`${urlBase}?${params.toString()}`, {
        method: 'GET',
        headers: baseHeaders(token),
        signal: AbortSignal.timeout(20000)
      })
      const data = await readJson(res)
      if (!res.ok) {
        return { ok: false, message: extractError(data) ?? `加载作品失败（HTTP ${res.status}）` }
      }
      const rawWorks = Array.isArray(data?.works)
        ? (data!.works as Array<Record<string, unknown>>)
        : []
      const pag = (data?.pagination ?? {}) as Record<string, unknown>
      cache.totalAll = Number(pag.totalCount ?? cache.totalAll) || cache.totalAll
      for (const w of rawWorks.map(normalizeWork)) cache.raw.push(w)
      cache.nextRawPage++
      if (rawWorks.length < rawPageSize) cache.done = true
      if (cache.totalAll > 0 && cache.raw.length >= cache.totalAll) cache.done = true
      // 单次请求最多扫描 40 页，避免极端翻页卡死
      if (cache.nextRawPage > 41) cache.done = true
    }

    if (cache.totalYes == null) {
      try {
        const p = worksQueryParams(query, '1', { page: 1, pageSize: 1 })
        const res = await apiFetch(`${urlBase}?${p.toString()}`, {
          method: 'GET',
          headers: baseHeaders(token),
          signal: AbortSignal.timeout(15000)
        })
        const data = await readJson(res)
        const pag = (data?.pagination ?? {}) as Record<string, unknown>
        cache.totalYes = res.ok ? Number(pag.totalCount ?? 0) || 0 : 0
      } catch {
        cache.totalYes = 0
      }
    }

    const filtered = filterBlacklisted(cache.raw.filter((w) => !w.hasSubtitle))
    const total =
      cache.totalAll > 0 && cache.totalYes != null
        ? Math.max(filtered.length, cache.totalAll - cache.totalYes)
        : filtered.length
    const start = (page - 1) * pageSize
    return {
      ok: true,
      message: '',
      data: {
        works: filtered.slice(start, start + pageSize),
        page,
        pageSize,
        totalCount: total
      }
    }
  } catch (e) {
    return { ok: false, message: `加载失败：${errMessage(e)}` }
  }
}

async function fetchWorksList(
  url: string,
  fallbackPage: number,
  fallbackPageSize: number,
  token: string
): Promise<WorksListResult> {
  try {
    const res = await apiFetch(url, {
      method: 'GET',
      headers: baseHeaders(token),
      signal: AbortSignal.timeout(20000)
    })
    const data = await readJson(res)
    if (!res.ok) {
      return { ok: false, message: extractError(data) ?? `加载作品失败（HTTP ${res.status}）` }
    }
    const rawWorks = Array.isArray(data?.works)
      ? (data!.works as Array<Record<string, unknown>>)
      : []
    const works = filterBlacklisted(rawWorks.map(normalizeWork))
    const pag = (data?.pagination ?? {}) as Record<string, unknown>
    return {
      ok: true,
      message: '',
      data: {
        works,
        page: Number(pag.currentPage ?? pag.page ?? fallbackPage) || fallbackPage,
        pageSize: Number(pag.pageSize ?? fallbackPageSize) || fallbackPageSize,
        totalCount: Number(pag.totalCount ?? works.length) || works.length
      }
    }
  } catch (e) {
    return { ok: false, message: `加载失败：${errMessage(e)}` }
  }
}

/** 关键词搜索（支持 $标签:xx$ / $社团:xx$ / $声优:xx$，同时兼容服务端 $tag:$ / $circle:$ / $va:$） */
export async function searchWorks(keyword: string, query: WorksQuery): Promise<WorksListResult> {
  const ctx = authContext()
  if (!ctx) return { ok: false, message: '请先在「设置」中登录' }
  const key = normalizeSearchKeyword((keyword ?? '').trim()).trim()
  if (!key) return { ok: false, message: '请输入搜索关键词' }
  return fetchWorksFiltered(
    `${ctx.base}/api/search/${encodeURIComponent(key)}`,
    query ?? {},
    ctx.token
  )
}

/** 我的收藏列表（已评分/收藏的作品） */
export async function listFavorites(query: WorksQuery): Promise<WorksListResult> {
  const ctx = authContext()
  if (!ctx) return { ok: false, message: '请先在「设置」中登录' }
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = Math.min(48, Math.max(1, Number(query.pageSize) || 20))
  const params = worksQueryParams(query, '0', { page, pageSize })
  return fetchWorksList(
    `${ctx.base}/api/review?${params.toString()}`,
    page,
    pageSize,
    ctx.token
  )
}

/** 添加收藏（rating 1-5）或取消收藏（rating = null） */
export async function setFavorite(workId: string, rating: number | null): Promise<Result> {
  const ctx = authContext()
  if (!ctx) return { ok: false, message: '请先在「设置」中登录' }
  const id = (workId ?? '').trim()
  if (!id) return { ok: false, message: '缺少作品 ID' }
  try {
    let res: Response
    if (rating == null) {
      res = await apiFetch(
        `${ctx.base}/api/review?work_id=${encodeURIComponent(id)}`,
        { method: 'DELETE', headers: baseHeaders(ctx.token), signal: AbortSignal.timeout(15000) }
      )
    } else {
      const workIdValue: number | string = /^\d+$/.test(id) ? Number(id) : id
      res = await apiFetch(`${ctx.base}/api/review`, {
        method: 'PUT',
        headers: baseHeaders(ctx.token),
        body: JSON.stringify({ work_id: workIdValue, rating: Math.min(5, Math.max(1, rating)) }),
        signal: AbortSignal.timeout(15000)
      })
    }
    const data = await readJson(res)
    if (!res.ok) {
      return { ok: false, message: extractError(data) ?? `操作失败（HTTP ${res.status}）` }
    }
    favoriteIdsCache = null
    return { ok: true, message: rating == null ? '已取消收藏' : '已收藏' }
  } catch (e) {
    return { ok: false, message: `操作失败：${errMessage(e)}` }
  }
}

/** 切换服务器 / 账号时清空所有按账号缓存的数据，避免旧账号状态串到新账号 */
export function clearAccountCaches(): void {
  favoriteIdsCache = null
  noSubtitleCache.clear()
}

let favoriteIdsCache: { ids: string[]; at: number } | null = null

/** 拉取全部已收藏作品 id（列表接口不返回 userRating，用来自查收藏状态） */
export async function getFavoriteIds(force = false): Promise<IdsResult> {
  const ctx = authContext()
  if (!ctx) return { ok: false, message: '请先在「设置」中登录' }
  if (!force && favoriteIdsCache && Date.now() - favoriteIdsCache.at < 30000) {
    return { ok: true, message: '', data: [...favoriteIdsCache.ids] }
  }
  const pageSize = 100
  const MAX_PAGES = 100
  const ids: string[] = []
  let total = 0
  try {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const res = await apiFetch(
        `${ctx.base}/api/review?page=${page}&pageSize=${pageSize}&order=release&sort=desc`,
        { method: 'GET', headers: baseHeaders(ctx.token), signal: AbortSignal.timeout(20000) }
      )
      const data = await readJson(res)
      if (!res.ok) {
        return {
          ok: false,
          message: extractError(data) ?? `加载收藏状态失败（HTTP ${res.status}）`
        }
      }
      const rawWorks = Array.isArray(data?.works)
        ? (data!.works as Array<Record<string, unknown>>)
        : []
      const pag = (data?.pagination ?? {}) as Record<string, unknown>
      total = Number(pag.totalCount ?? total) || total
      for (const w of rawWorks) {
        if (w.id != null) ids.push(String(w.id))
      }
      if (rawWorks.length < pageSize) break
      if (total > 0 && page * pageSize >= total) break
    }
    favoriteIdsCache = { ids, at: Date.now() }
    return { ok: true, message: '', data: [...ids] }
  } catch (e) {
    return { ok: false, message: `加载收藏状态失败：${errMessage(e)}` }
  }
}

/** 标签 / 社团 / 声优列表 */
export async function listCategories(kind: CategoryKind): Promise<CategoriesResult> {
  const ctx = authContext()
  if (!ctx) return { ok: false, message: '请先在「设置」中登录' }
  const allowed: CategoryKind[] = ['tags', 'circles', 'vas']
  if (!allowed.includes(kind)) return { ok: false, message: '未知分类' }
  try {
    const res = await apiFetch(`${ctx.base}/api/${kind}/`, {
      method: 'GET',
      headers: baseHeaders(ctx.token),
      signal: AbortSignal.timeout(20000)
    })
    const text = await res.text()
    let data: unknown = null
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      data = null
    }
    if (!res.ok) {
      const err =
        data && typeof data === 'object' && !Array.isArray(data)
          ? extractError(data as Record<string, unknown>)
          : null
      return { ok: false, message: err ?? `加载失败（HTTP ${res.status}）` }
    }
    const arr = Array.isArray(data) ? (data as Array<Record<string, unknown>>) : []
    const list: CategoryItem[] = arr
      .map((raw) => ({
        id: String(raw.id ?? ''),
        name: asString(raw.name),
        count: Number(raw.count ?? 0) || 0
      }))
      .filter((i) => i.name)
    list.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'))
    return { ok: true, message: '', data: list }
  } catch (e) {
    return { ok: false, message: `加载失败：${errMessage(e)}` }
  }
}

/** 播放列表内的作品（分页） */
export async function listPlaylistWorks(playlistId: string, query: WorksQuery): Promise<WorksListResult> {
  const ctx = authContext()
  if (!ctx) return { ok: false, message: '请先在「设置」中登录' }
  const id = (playlistId ?? '').trim()
  if (!id) return { ok: false, message: '缺少播放列表 ID' }
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = Math.min(48, Math.max(1, Number(query.pageSize) || 20))
  const params = worksQueryParams(query, '0', { page, pageSize })
  params.set('id', id)
  return fetchWorksList(
    `${ctx.base}/api/playlist/get-playlist-works?${params.toString()}`,
    page,
    pageSize,
    ctx.token
  )
}

async function postPlaylistAction(path: string, body: unknown): Promise<Result> {
  const ctx = authContext()
  if (!ctx) return { ok: false, message: '请先在「设置」中登录' }
  try {
    const res = await apiFetch(`${ctx.base}${path}`, {
      method: 'POST',
      headers: baseHeaders(ctx.token),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    })
    const data = await readJson(res)
    if (!res.ok) {
      return { ok: false, message: extractError(data) ?? `操作失败（HTTP ${res.status}）` }
    }
    if (data && typeof data.error === 'string' && data.error) {
      return { ok: false, message: data.error }
    }
    return { ok: true, message: '' }
  } catch (e) {
    return { ok: false, message: `操作失败：${errMessage(e)}` }
  }
}

export async function createPlaylist(param: PlaylistCreateParam): Promise<Result> {
  const name = (param.name ?? '').trim()
  if (!name) return { ok: false, message: '请填写播放列表名称' }
  return postPlaylistAction('/api/playlist/create-playlist', {
    name,
    privacy: Number(param.privacy) || 0,
    locale: 'zh-CN',
    description: param.description ?? '',
    works: param.works ?? []
  })
}

export async function updatePlaylist(param: PlaylistUpdateParam): Promise<Result> {
  const name = (param.name ?? '').trim()
  if (!name) return { ok: false, message: '请填写播放列表名称' }
  return postPlaylistAction('/api/playlist/edit-playlist-metadata', {
    id: param.id,
    data: {
      name,
      privacy: Number(param.privacy) || 0,
      description: param.description ?? ''
    }
  })
}

export async function deletePlaylist(id: string): Promise<Result> {
  if (!id) return { ok: false, message: '缺少播放列表 ID' }
  return postPlaylistAction('/api/playlist/delete-playlist', { id })
}

export async function changePlaylistWorks(
  playlistId: string,
  works: string[],
  add: boolean
): Promise<Result> {
  if (!playlistId || works.length === 0) return { ok: false, message: '参数不完整' }
  return postPlaylistAction(
    add ? '/api/playlist/add-works-to-playlist' : '/api/playlist/remove-works-from-playlist',
    { id: playlistId, works }
  )
}

/* ---------- aria2 / Motrix RPC ---------- */
async function aria2Call(
  method: string,
  params: unknown[]
): Promise<{ ok: boolean; message: string; data?: unknown }> {
  const cfg = readConfig()
  const url = (cfg.aria2Url || 'http://127.0.0.1:16800/jsonrpc').trim()
  const fullParams = cfg.aria2Secret ? [`token:${cfg.aria2Secret}`, ...params] : params
  try {
    // aria2 是本机/局域网 RPC，直连即可，不走目标站点的代理策略
    const res = await net.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 'happiear', method, params: fullParams }),
      signal: AbortSignal.timeout(8000)
    })
    const text = await res.text()
    let data: Record<string, unknown> | null = null
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : null
    } catch {
      data = null
    }
    if (!res.ok) return { ok: false, message: `aria2 返回 HTTP ${res.status}` }
    const err = data?.error as { message?: unknown } | undefined
    if (err) return { ok: false, message: String(err.message || 'aria2 调用失败') }
    return { ok: true, message: '', data: data?.result }
  } catch (e) {
    return { ok: false, message: `无法连接 aria2（${errMessage(e)}）` }
  }
}

export async function testAria2(): Promise<Result> {
  const r = await aria2Call('aria2.getVersion', [])
  return r.ok ? { ok: true, message: 'aria2 连接正常' } : { ok: false, message: r.message }
}

export async function addAria2Downloads(uris: string[], dir?: string): Promise<Result> {
  const list = (Array.isArray(uris) ? uris : []).filter(
    (u): u is string => typeof u === 'string' && u.length > 0
  )
  if (list.length === 0) return { ok: false, message: '没有可下载的地址' }
  const cfg = readConfig()
  const saveDir = (dir?.trim() || cfg.downloadDir || '').trim()
  const options: Record<string, string> = {}
  if (saveDir) options.dir = saveDir
  const res = await aria2Call('aria2.addUri', [list, options])
  return res.ok
    ? { ok: true, message: `已提交 ${list.length} 个下载任务` }
    : { ok: false, message: res.message }
}

function asNumber(v: unknown): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim()) {
    const n = Number(v)
    if (Number.isFinite(n)) return n
  }
  return 0
}

function normalizeAria2Task(raw: unknown): Aria2Task | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const gid = typeof r.gid === 'string' ? r.gid : ''
  if (!gid) return null
  const files = Array.isArray(r.files)
    ? r.files
        .map((f) => {
          if (!f || typeof f !== 'object') return ''
          const file = f as Record<string, unknown>
          if (typeof file.path === 'string' && file.path) return file.path
          const uris = Array.isArray(file.uris) ? file.uris : []
          const first = uris[0] as { uri?: unknown } | undefined
          return typeof first?.uri === 'string' ? first.uri : ''
        })
        .filter(Boolean)
    : []
  const name = files.length > 0 ? basename(files[0]) : gid.slice(0, 10)
  return {
    gid,
    name,
    status: typeof r.status === 'string' ? r.status : '',
    totalLength: asNumber(r.totalLength),
    completedLength: asNumber(r.completedLength),
    downloadSpeed: asNumber(r.downloadSpeed),
    connections: asNumber(r.connections),
    errorCode: typeof r.errorCode === 'string' ? r.errorCode : '',
    errorMessage: typeof r.errorMessage === 'string' ? r.errorMessage : '',
    files
  }
}

/** 读取 aria2 当前 / 等待 / 已结束任务与全局速度 */
export async function listAria2Tasks(): Promise<Aria2TasksResult> {
  const [activeRes, waitingRes, stoppedRes, statRes] = await Promise.all([
    aria2Call('aria2.tellActive', []),
    aria2Call('aria2.tellWaiting', [0, 100]),
    aria2Call('aria2.tellStopped', [0, 100]),
    aria2Call('aria2.getGlobalStat', [])
  ])
  const failed = [activeRes, waitingRes, stoppedRes, statRes].find((r) => !r.ok)
  if (failed) return { ok: false, message: failed.message }

  const toTasks = (data: unknown): Aria2Task[] =>
    Array.isArray(data) ? data.map(normalizeAria2Task).filter((t): t is Aria2Task => !!t) : []

  const stat =
    statRes.data && typeof statRes.data === 'object'
      ? (statRes.data as Record<string, unknown>)
      : {}
  const data: Aria2TasksData = {
    active: toTasks(activeRes.data),
    waiting: toTasks(waitingRes.data),
    stopped: toTasks(stoppedRes.data),
    downloadSpeed: asNumber(stat.downloadSpeed),
    numActive: asNumber(stat.numActive),
    numWaiting: asNumber(stat.numWaiting),
    numStopped: asNumber(stat.numStopped)
  }
  return { ok: true, message: '', data }
}

/** 暂停 / 继续 / 移除 aria2 任务 */
export async function controlAria2Task(gid: string, action: 'pause' | 'resume' | 'remove' | 'clear'): Promise<Result> {
  if (!gid) return { ok: false, message: '缺少任务 GID' }
  const method =
    action === 'clear'
      ? 'aria2.removeDownloadResult'
      : action === 'pause'
        ? 'aria2.pause'
        : action === 'resume'
          ? 'aria2.resume'
          : 'aria2.remove'
  const res = await aria2Call(method, [gid])
  return res.ok ? { ok: true, message: '操作已提交' } : { ok: false, message: res.message }
}

export async function login({ host, hosts, name, password }: LoginParam): Promise<LoginResult> {
  if (!name || !password) return { ok: false, message: '请输入用户名和密码' }

  // 多域名模式：逐个尝试候选地址，取第一个登录成功者
  const candidates = (Array.isArray(hosts) && hosts.length > 0 ? hosts : [host])
    .map((h) => normalizeHost(h))
    .filter(Boolean)
  if (candidates.length === 0) return { ok: false, message: '请先填写服务器 API 地址' }
  const invalid = candidates.find((h) => !/^https?:\/\//i.test(h))
  if (invalid) return { ok: false, message: `服务器地址需以 http:// 或 https:// 开头：${invalid}` }

  const failures: string[] = []
  for (const base of candidates) {
    try {
      const res = await apiFetch(`${base}/api/auth/me`, {
        method: 'POST',
        headers: baseHeaders(''),
        body: JSON.stringify({ name, password }),
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })
      const data = await readJson(res)
      if (!res.ok) {
        const msg = extractError(data) ?? `HTTP ${res.status}`
        failures.push(`${base}：${msg}`)
        continue
      }
      const token = typeof data?.token === 'string' ? data.token : ''
      if (!token) {
        failures.push(`${base}：返回数据中没有 token 字段`)
        continue
      }
      // 成功：把当前生效的域名写入 host，后续所有 API 都用这个域名
      saveConfig({ host: base, token })
      clearAccountCaches()
      const tried = candidates.length > 1 ? `（已尝试 ${failures.length + 1}/${candidates.length} 个域名）` : ''
      return { ok: true, token, message: `获取 Token 成功${tried}` }
    } catch (e) {
      failures.push(`${base}：${errMessage(e)}`)
    }
  }

  const detail = failures.join('；')
  return {
    ok: false,
    message:
      candidates.length > 1
        ? `所有域名均登录失败：${detail}。若这些域名已失效（404），请更换 API 地址；若该网站只有一个域名，请等待网站修复。`
        : `登录请求失败：${detail}`
  }
}

/** 解析 JWT 里的 exp（毫秒时间戳），解析失败返回 null */
export function tokenExpiresAt(token: string): number | null {
  try {
    const part = String(token ?? '').split('.')[1]
    if (!part) return null
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
    const json = JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as { exp?: unknown }
    const exp = Number(json.exp)
    return Number.isFinite(exp) && exp > 0 ? exp * 1000 : null
  } catch {
    return null
  }
}

export async function checkLogin(): Promise<CheckResult> {
  const cfg = readConfig()
  if (!normalizeHost(cfg.host) || !cfg.token) {
    return { ok: true, loggedIn: false, message: '当前未登录，请登录后使用' }
  }
  try {
    const res = await apiFetch(`${normalizeHost(cfg.host)}/api/auth/me`, {
      method: 'GET',
      headers: baseHeaders(cfg.token),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
    const data = await readJson(res)
    if (!res.ok) {
      if (res.status === 401) {
        return { ok: false, loggedIn: false, message: '登录已过期，请重新登录', code: 'AUTH_EXPIRED' }
      }
      const msg = extractError(data) ?? `校验失败（HTTP ${res.status}）`
      return { ok: false, loggedIn: false, message: msg }
    }
    const user = (data?.user ?? null) as UserInfo | null
    const loggedIn = !!user?.loggedIn
    const expiresAt = tokenExpiresAt(cfg.token)
    const expired = !!expiresAt && expiresAt <= Date.now()
    if (loggedIn && expired) {
      return { ok: false, loggedIn: false, user, expiresAt, message: '登录已过期，请重新登录获取 Token' }
    }
    if (loggedIn && expiresAt && expiresAt - Date.now() < 7 * 24 * 3600 * 1000) {
      const days = Math.max(1, Math.ceil((expiresAt - Date.now()) / (24 * 3600 * 1000)))
      return { ok: true, loggedIn, user, expiresAt, message: `登录有效（${days} 天后到期）` }
    }
    return {
      ok: true,
      loggedIn,
      user,
      expiresAt,
      message: loggedIn ? '登录有效' : '登录已失效，请重新登录获取 Token'
    }
  } catch (e) {
    return { ok: false, loggedIn: false, message: errMessage(e) }
  }
}


/** 依次测试候选服务器地址的响应延迟（以 /api/auth/me 是否可达为准） */
export async function speedTestHosts(hosts: string[]): Promise<HostSpeedResult[]> {
  const cfg = readConfig()
  const candidates = Array.from(
    new Set(
      (Array.isArray(hosts) && hosts.length > 0 ? hosts : cfg.apiHosts?.length ? cfg.apiHosts : [cfg.host])
        .map((h) => normalizeHost(h))
        .filter(Boolean)
    )
  ).slice(0, 20)
  const results: HostSpeedResult[] = []
  for (const host of candidates) {
    const started = Date.now()
    try {
      const res = await apiFetch(`${host}/api/auth/me`, {
        method: 'GET',
        headers: baseHeaders(cfg.token),
        signal: AbortSignal.timeout(6000)
      })
      const ms = Date.now() - started
      results.push({
        host,
        ok: res.status < 500,
        ms,
        message: res.status < 500 ? `HTTP ${res.status}` : `HTTP ${res.status}`
      })
    } catch (e) {
      results.push({ host, ok: false, ms: Date.now() - started, message: errMessage(e) })
    }
  }
  results.sort((a, b) => Number(b.ok) - Number(a.ok) || a.ms - b.ms)
  return results
}
