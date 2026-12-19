import { existsSync, readdirSync, statSync } from 'fs'
import { basename, extname, join, relative, sep } from 'path'
import { pathToFileURL } from 'url'
import type {
  LocalLibraryData,
  LocalLibraryGroup,
  LocalLibraryResult,
  TrackItem,
  WorkItem
} from '../shared/types'
import { readConfig } from './config'

const VIDEO_EXTS = new Set(['.mp4', '.mkv', '.avi', '.webm', '.mov', '.m4v', '.wmv', '.flv', '.ts'])
const AUDIO_EXTS = new Set([
  '.mp3',
  '.m4a',
  '.aac',
  '.flac',
  '.wav',
  '.ogg',
  '.opus',
  '.webm',
  '.mp4',
  '.m4b',
  '.mkv',
  '.avi',
  '.mov',
  '.m4v',
  '.wmv',
  '.flv',
  '.ts'
])
const MAX_DEPTH = 4
const MAX_FILES = 1200

interface FoundFile {
  path: string
  folder: string
  updatedAt: number
}

function walk(dir: string, root: string, depth: number, out: FoundFile[]): void {
  if (depth > MAX_DEPTH || out.length >= MAX_FILES) return
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (out.length >= MAX_FILES) break
    if (entry.name.startsWith('.')) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      walk(full, root, depth + 1, out)
      continue
    }
    if (!entry.isFile()) continue
    if (!AUDIO_EXTS.has(extname(entry.name).toLowerCase())) continue
    let updatedAt = 0
    try {
      updatedAt = statSync(full).mtimeMs
    } catch {
      // 忽略
    }
    const rel = relative(root, full)
    const folder = rel.includes(sep) ? rel.slice(0, rel.lastIndexOf(sep)) : ''
    out.push({ path: full, folder, updatedAt })
  }
}

function extractRj(name: string): string {
  const m = name.match(/RJ\s*(\d+)/i)
  return m ? `RJ${m[1].padStart(8, '0')}` : ''
}

function makeWork(label: string, folder: string): WorkItem {
  const rj = extractRj(label) || extractRj(folder)
  return {
    id: rj || label || folder,
    rj,
    title: label || folder || '未命名作品',
    circle: '',
    cover: '',
    mainCover: '',
    tags: [],
    vas: [],
    hasSubtitle: false,
    nsfw: false,
    dlCount: '',
    rate: 0,
    release: '',
    price: 0,
    languageEditions: [],
    userRating: null
  }
}

/** 扫描下载目录，生成可离线播放的本地曲库 */
export function scanLocalLibrary(): LocalLibraryResult {
  const root = readConfig().downloadDir.trim()
  if (!root) {
    return { ok: true, message: '尚未设置下载目录', data: { root: '', exists: false, groups: [], totalFiles: 0 } }
  }
  if (!existsSync(root)) {
    return { ok: true, message: '下载目录不存在', data: { root, exists: false, groups: [], totalFiles: 0 } }
  }

  const files: FoundFile[] = []
  walk(root, root, 0, files)
  const byFolder = new Map<string, FoundFile[]>()
  for (const file of files) {
    const key = file.folder || '__root__'
    const list = byFolder.get(key) ?? []
    list.push(file)
    byFolder.set(key, list)
  }

  const groups: LocalLibraryGroup[] = []
  for (const [key, list] of byFolder) {
    const label = key === '__root__' ? '下载目录' : basename(key.replace(/\//g, sep))
    const work = makeWork(label, key)
    const tracks: TrackItem[] = list
      .slice()
      .sort((a, b) => basename(a.path).localeCompare(basename(b.path), 'zh-CN'))
      .map((file) => {
        const title = basename(file.path, extname(file.path))
        return {
          key: file.path,
          title,
          duration: 0,
          streamUrl: pathToFileURL(file.path).href,
          lowUrl: '',
          downloadUrl: '',
          subtitleUrl: '',
          isVideo: VIDEO_EXTS.has(extname(file.path).toLowerCase()),
          needsDownload: false
        }
      })
    groups.push({
      work,
      label,
      path: key === '__root__' ? root : join(root, key),
      tracks,
      updatedAt: Math.max(...list.map((f) => f.updatedAt))
    })
  }

  groups.sort((a, b) => b.updatedAt - a.updatedAt)
  const data: LocalLibraryData = {
    root,
    exists: true,
    groups,
    totalFiles: files.length
  }
  return { ok: true, message: '', data }
}
