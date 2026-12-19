import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'

/**
 * 歌单别名映射：playlistId -> 绑定的声优别名列表。
 * 单独存到 userData/playlistAliases.json，不与 config.json 混在一起。
 * 写入时过滤空值、去重、限制长度；加载后按有效歌单 id 清理无效项。
 */
type AliasMap = Record<string, string[]>

const MAX_ALIAS_LEN = 80
const MAX_ALIASES_PER_PLAYLIST = 50

function aliasFile(): string {
  return join(app.getPath('userData'), 'playlistAliases.json')
}

/** 清洗单条别名：去空白、去空值、限长 */
function cleanAlias(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const s = value.trim()
  if (!s) return null
  return s.length > MAX_ALIAS_LEN ? s.slice(0, MAX_ALIAS_LEN) : s
}

/** 清洗整个映射：过滤空 id / 空别名 / 重复项 / 超过上限的别名 */
function cleanMap(raw: unknown): AliasMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out: AliasMap = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const id = String(key ?? '').trim()
    if (!id || !Array.isArray(value)) continue
    const seen = new Set<string>()
    const aliases: string[] = []
    for (const item of value) {
      const a = cleanAlias(item)
      if (!a || seen.has(a)) continue
      seen.add(a)
      aliases.push(a)
      if (aliases.length >= MAX_ALIASES_PER_PLAYLIST) break
    }
    // 空别名列表不留，避免脏数据堆积
    if (aliases.length > 0) out[id] = aliases
  }
  return out
}

export function readAliases(): AliasMap {
  try {
    const file = aliasFile()
    if (!existsSync(file)) return {}
    return cleanMap(JSON.parse(readFileSync(file, 'utf-8')))
  } catch {
    return {}
  }
}

export function writeAliases(map: AliasMap): void {
  try {
    const file = aliasFile()
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(cleanMap(map)), 'utf-8')
  } catch {
    // 写入失败不影响使用
  }
}

export function getAliases(playlistId: string): string[] {
  const id = String(playlistId ?? '').trim()
  if (!id) return []
  return readAliases()[id] ?? []
}

/** 给歌单绑定别名；返回最新的该歌单别名列表 */
export function addAlias(playlistId: string, alias: string): string[] {
  const id = String(playlistId ?? '').trim()
  const a = cleanAlias(alias)
  if (!id || !a) return getAliases(playlistId)
  const all = readAliases()
  const list = all[id] ?? []
  if (!list.includes(a)) list.push(a)
  all[id] = list
  writeAliases(all)
  return list
}

/** 解除歌单的某个别名；返回最新的该歌单别名列表 */
export function removeAlias(playlistId: string, alias: string): string[] {
  const id = String(playlistId ?? '').trim()
  if (!id) return []
  const all = readAliases()
  const list = (all[id] ?? []).filter((x) => x !== alias)
  if (list.length > 0) all[id] = list
  else delete all[id]
  writeAliases(all)
  return list
}

/**
 * 按有效歌单 id 清理：删除已不存在歌单的别名、空别名、重复项。
 * 在播放列表加载成功后调用，保证映射文件只留有效歌单。
 */
export function pruneAliases(validIds: string[]): void {
  const valid = new Set(validIds.map((x) => String(x ?? '').trim()).filter(Boolean))
  const all = readAliases()
  const pruned: AliasMap = {}
  for (const [id, list] of Object.entries(all)) {
    if (!valid.has(id)) continue
    const seen = new Set<string>()
    const aliases: string[] = []
    for (const item of list) {
      const a = cleanAlias(item)
      if (!a || seen.has(a)) continue
      seen.add(a)
      aliases.push(a)
    }
    if (aliases.length > 0) pruned[id] = aliases
  }
  writeAliases(pruned)
}
