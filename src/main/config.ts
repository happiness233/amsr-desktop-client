import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { shortenAccelerator } from '../shared/shortcuts'
import type { AppConfig, ShortcutsConfig } from '../shared/types'

export const DEFAULT_SHORTCUTS: ShortcutsConfig = {
  togglePlay: 'Ctrl+Alt+Space',
  prev: 'Ctrl+Alt+Left',
  next: 'Ctrl+Alt+Right',
  toggleLyric: 'Ctrl+Alt+L',
  toggleWindow: 'Ctrl+Alt+H'
}

const GITHUB_UPDATE_URL =
  'https://github.com/happiness233/amsr-desktop-client/releases/latest/download/'
const LEGACY_UPDATE_URL = /(?:127\.0\.0\.1|localhost):18090/i

/** 旧版本写在配置里的本地更新源，自动迁移为 GitHub Releases 地址 */
function normalizeUpdateUrl(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s || LEGACY_UPDATE_URL.test(s)) return GITHUB_UPDATE_URL
  return s
}

let configMigrated = false

/** 启动时把磁盘配置里的旧更新地址改写成新地址（保留其余字段） */
function migrateConfigOnDisk(): void {
  if (configMigrated) return
  configMigrated = true
  try {
    const file = getConfigPath()
    if (!existsSync(file)) return
    const raw = JSON.parse(readFileSync(file, 'utf-8')) as Record<string, unknown>
    if (typeof raw.updateUrl === 'string' && raw.updateUrl.trim() !== normalizeUpdateUrl(raw.updateUrl)) {
      raw.updateUrl = normalizeUpdateUrl(raw.updateUrl)
      writeFileSync(file, JSON.stringify(raw, null, 2), 'utf-8')
    }
  } catch {
    // 迁移失败不影响读取，内存里仍会使用新地址
  }
}

const DEFAULT_CONFIG: AppConfig = {
  host: '',
  hostMode: 'single',
  apiHosts: [],
  token: '',
  nonPrivate: false,
  lrcFolder: '',
  lrcZipFolder: '',
  aria2Url: 'http://127.0.0.1:16800/jsonrpc',
  aria2Secret: '',
  downloadDir: '',
  blackWorks: [],
  blackTags: [],
  closeToTray: true,
  gpuAcceleration: true,
  updateUrl: GITHUB_UPDATE_URL,
  proxyMode: 'auto',
  proxyUrl: '',
  proxyGuideShown: false,
  lyricColor: '#a9c6ff',
  lyricNextColor: '#b9c2d0',
  lyricWindowWidth: 920,
  lyricWindowHeight: 150,
  lyricBgOpacity: 58,
  lyricFontSize: 21,
  lyricAutoShow: true,
  shortcuts: { ...DEFAULT_SHORTCUTS }
}

const HEX_COLOR = /^#[\da-fA-F]{6}$/

function normalizeColor(v: unknown, fallback: string): string {
  if (typeof v !== 'string') return fallback
  const s = v.trim()
  return HEX_COLOR.test(s) ? s.toLowerCase() : fallback
}

function normalizeLyricSize(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.round(Math.min(max, Math.max(min, n)))
}

export function getConfigPath(): string {
  return join(app.getPath('userData'), 'config.json')
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v
    .map((x) => (typeof x === 'string' ? x.trim() : ''))
    .filter(Boolean)
}

function normalizeShortcuts(raw: unknown): ShortcutsConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<ShortcutsConfig>) : {}
  const pick = (key: keyof ShortcutsConfig): string => {
    const v = obj[key]
    if (typeof v !== 'string') return DEFAULT_SHORTCUTS[key]
    return shortenAccelerator(v.trim())
  }
  return {
    togglePlay: pick('togglePlay'),
    prev: pick('prev'),
    next: pick('next'),
    toggleLyric: pick('toggleLyric'),
    toggleWindow: pick('toggleWindow')
  }
}

export function readConfig(): AppConfig {
  try {
    migrateConfigOnDisk()
    const file = getConfigPath()
    if (!existsSync(file)) return { ...DEFAULT_CONFIG, shortcuts: { ...DEFAULT_SHORTCUTS } }
    const raw = JSON.parse(readFileSync(file, 'utf-8')) as Partial<AppConfig>
    return {
      host: typeof raw.host === 'string' ? raw.host : '',
      hostMode: raw.hostMode === 'multi' ? 'multi' : 'single',
      apiHosts: asStringArray(raw.apiHosts),
      token: typeof raw.token === 'string' ? raw.token : '',
      nonPrivate: raw.nonPrivate === true,
      lrcFolder: typeof raw.lrcFolder === 'string' ? raw.lrcFolder : '',
      lrcZipFolder: typeof raw.lrcZipFolder === 'string' ? raw.lrcZipFolder : '',
      aria2Url:
        typeof raw.aria2Url === 'string' && raw.aria2Url.trim()
          ? raw.aria2Url.trim()
          : DEFAULT_CONFIG.aria2Url,
      aria2Secret: typeof raw.aria2Secret === 'string' ? raw.aria2Secret : '',
      downloadDir: typeof raw.downloadDir === 'string' ? raw.downloadDir : '',
      blackWorks: asStringArray(raw.blackWorks),
      blackTags: asStringArray(raw.blackTags),
      closeToTray: raw.closeToTray !== false,
      gpuAcceleration: raw.gpuAcceleration !== false,
      updateUrl: normalizeUpdateUrl(raw.updateUrl),
      proxyMode: ['auto', 'direct', 'system', 'manual'].includes(raw.proxyMode ?? '')
        ? (raw.proxyMode as AppConfig['proxyMode'])
        : DEFAULT_CONFIG.proxyMode,
      proxyUrl: typeof raw.proxyUrl === 'string' ? raw.proxyUrl.trim() : '',
      proxyGuideShown: raw.proxyGuideShown === true,
      lyricColor: normalizeColor(raw.lyricColor, DEFAULT_CONFIG.lyricColor),
      lyricNextColor: normalizeColor(raw.lyricNextColor, DEFAULT_CONFIG.lyricNextColor),
      lyricWindowWidth: normalizeLyricSize(
        raw.lyricWindowWidth,
        DEFAULT_CONFIG.lyricWindowWidth,
        360,
        2400
      ),
      lyricWindowHeight: normalizeLyricSize(
        raw.lyricWindowHeight,
        DEFAULT_CONFIG.lyricWindowHeight,
        72,
        600
      ),
      lyricBgOpacity: normalizeLyricSize(raw.lyricBgOpacity, DEFAULT_CONFIG.lyricBgOpacity, 0, 100),
      lyricFontSize: normalizeLyricSize(raw.lyricFontSize, DEFAULT_CONFIG.lyricFontSize, 12, 48),
      lyricAutoShow: raw.lyricAutoShow !== false,
      shortcuts: normalizeShortcuts(raw.shortcuts)
    }
  } catch {
    return { ...DEFAULT_CONFIG, shortcuts: { ...DEFAULT_SHORTCUTS } }
  }
}

export function saveConfig(patch: Partial<AppConfig>): AppConfig {
  const current = readConfig()
  const next: AppConfig = { ...current, shortcuts: { ...current.shortcuts } }
  if (typeof patch.host === 'string') next.host = patch.host.trim()
  if (patch.hostMode === 'multi' || patch.hostMode === 'single') next.hostMode = patch.hostMode
  if (Array.isArray(patch.apiHosts)) next.apiHosts = asStringArray(patch.apiHosts)
  if (typeof patch.token === 'string') next.token = patch.token.trim()
  if (typeof patch.nonPrivate === 'boolean') next.nonPrivate = patch.nonPrivate
  if (typeof patch.lrcFolder === 'string') next.lrcFolder = patch.lrcFolder.trim()
  if (typeof patch.lrcZipFolder === 'string') next.lrcZipFolder = patch.lrcZipFolder.trim()
  if (typeof patch.aria2Url === 'string') {
    next.aria2Url = patch.aria2Url.trim() || DEFAULT_CONFIG.aria2Url
  }
  if (typeof patch.aria2Secret === 'string') next.aria2Secret = patch.aria2Secret.trim()
  if (typeof patch.downloadDir === 'string') next.downloadDir = patch.downloadDir.trim()
  if (Array.isArray(patch.blackWorks)) next.blackWorks = asStringArray(patch.blackWorks)
  if (Array.isArray(patch.blackTags)) next.blackTags = asStringArray(patch.blackTags)
  if (typeof patch.closeToTray === 'boolean') next.closeToTray = patch.closeToTray
  if (typeof patch.gpuAcceleration === 'boolean') next.gpuAcceleration = patch.gpuAcceleration
  if (typeof patch.updateUrl === 'string') {
    next.updateUrl = normalizeUpdateUrl(patch.updateUrl)
  }
  if (patch.proxyMode && ['auto', 'direct', 'system', 'manual'].includes(patch.proxyMode)) {
    next.proxyMode = patch.proxyMode
  }
  if (typeof patch.proxyUrl === 'string') next.proxyUrl = patch.proxyUrl.trim()
  if (typeof patch.proxyGuideShown === 'boolean') next.proxyGuideShown = patch.proxyGuideShown
  if (typeof patch.lyricColor === 'string') {
    next.lyricColor = normalizeColor(patch.lyricColor, DEFAULT_CONFIG.lyricColor)
  }
  if (typeof patch.lyricNextColor === 'string') {
    next.lyricNextColor = normalizeColor(patch.lyricNextColor, DEFAULT_CONFIG.lyricNextColor)
  }
  if (patch.lyricWindowWidth !== undefined) {
    next.lyricWindowWidth = normalizeLyricSize(
      patch.lyricWindowWidth,
      DEFAULT_CONFIG.lyricWindowWidth,
      360,
      2400
    )
  }
  if (patch.lyricWindowHeight !== undefined) {
    next.lyricWindowHeight = normalizeLyricSize(
      patch.lyricWindowHeight,
      DEFAULT_CONFIG.lyricWindowHeight,
      72,
      600
    )
  }
  if (patch.lyricBgOpacity !== undefined) {
    next.lyricBgOpacity = normalizeLyricSize(
      patch.lyricBgOpacity,
      DEFAULT_CONFIG.lyricBgOpacity,
      0,
      100
    )
  }
  if (patch.lyricFontSize !== undefined) {
    next.lyricFontSize = normalizeLyricSize(
      patch.lyricFontSize,
      DEFAULT_CONFIG.lyricFontSize,
      12,
      48
    )
  }
  if (typeof patch.lyricAutoShow === 'boolean') next.lyricAutoShow = patch.lyricAutoShow
  if (patch.shortcuts && typeof patch.shortcuts === 'object') {
    next.shortcuts = normalizeShortcuts({ ...current.shortcuts, ...patch.shortcuts })
  }
  try {
    const file = getConfigPath()
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(next, null, 2), 'utf-8')
  } catch {
    // 写入失败时仍返回内存中的结果，由调用方展示提示
  }
  return next
}
