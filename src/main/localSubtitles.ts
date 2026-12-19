import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { join } from 'path'
import type { LocalSubtitleEntry, LocalSubtitlesResult, SubtitleResult } from '../shared/types'
import { readConfig } from './config'
import { readZip } from './zip'

const SUB_EXT = /\.(lrc|vtt|srt)$/i

function decodeText(buf: Buffer): string {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.subarray(3).toString('utf-8')
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString('utf16le')
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    try {
      return new TextDecoder('gbk').decode(buf)
    } catch {
      return buf.toString('latin1')
    }
  }
}

function normalizedDigits(input: string): string {
  const m = input.match(/\d{5,}/g)
  if (!m) return ''
  return m.map((x) => x.replace(/^0+/, '') || '0').join(',')
}

function rjMatches(name: string, target: string): boolean {
  // target 可能是 "RJ01683351" 或纯数字，统一提取数字后去掉前导零再比较
  const tDigits = target.match(/\d{5,}/g)
  const targets = tDigits
    ? tDigits.map((x) => x.replace(/^0+/, '') || '0')
    : [target.replace(/^0+/, '') || '0']
  const parts = normalizedDigits(name).split(',')
  return targets.some((t) => parts.includes(t))
}

function pickIndex<T>(arr: T[], index: number): T | null {
  if (arr.length === 0) return null
  const i = Math.min(Math.max(0, index), arr.length - 1)
  return arr[i] ?? null
}

/**
 * 按作品编号（RJ 号）和音轨序号查找本地字幕：
 * 1. 优先「字幕压缩包文件夹」里的同名 zip
 * 2. 再找「字幕根文件夹」里的同名子文件夹
 */
export function resolveLocalSubtitle(rj: string, index: number): SubtitleResult {
  const id = (rj ?? '').trim()
  if (!id) return { ok: false, message: '缺少作品编号' }
  const cfg = readConfig()

  // 1) ZIP 字幕包文件夹
  const zipDir = cfg.lrcZipFolder
  if (zipDir && existsSync(zipDir)) {
    try {
      const zipName = readdirSync(zipDir)
        .filter((f) => /\.zip$/i.test(f))
        .sort((a, b) => a.localeCompare(b, 'zh-CN'))
        .find((f) => rjMatches(f, id))
      if (zipName) {
        const zip = readZip(readFileSync(join(zipDir, zipName)))
        const entries = zip.entries
          .filter(
            (e) =>
              !e.name.endsWith('/') &&
              SUB_EXT.test(e.name) &&
              !e.name.includes('__MACOSX') &&
              !e.name.split('/').pop()!.startsWith('.')
          )
          .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
        const picked = pickIndex(entries, index)
        if (picked) {
          return {
            ok: true,
            message: '',
            data: {
              content: decodeText(zip.extract(picked)),
              fileName: picked.name,
              source: 'zip'
            }
          }
        }
      }
    } catch {
      // 继续尝试文件夹方式
    }
  }

  // 2) 字幕根文件夹（每个作品一个子文件夹）
  const folder = cfg.lrcFolder
  if (folder && existsSync(folder)) {
    try {
      const workDir = readdirSync(folder)
        .filter((f) => {
          try {
            return statSync(join(folder, f)).isDirectory() && rjMatches(f, id)
          } catch {
            return false
          }
        })
        .sort((a, b) => a.localeCompare(b, 'zh-CN'))[0]
      if (workDir) {
        const names = readdirSync(join(folder, workDir))
          .filter((f) => SUB_EXT.test(f))
          .sort((a, b) => a.localeCompare(b, 'zh-CN'))
        const picked = pickIndex(names, index)
        if (picked) {
          return {
            ok: true,
            message: '',
            data: {
              content: decodeText(readFileSync(join(folder, workDir, picked))),
              fileName: picked,
              source: 'folder'
            }
          }
        }
      }
    } catch {
      // 忽略读取异常
    }
  }

  return { ok: false, message: '未找到本地字幕' }
}

function displayRj(name: string): string {
  const m = name.match(/\d{5,}/)
  if (!m) return name
  const digits = m[0].length >= 8 ? m[0] : m[0].padStart(8, '0')
  return `RJ${digits}`
}

/** 扫描已配置的字幕压缩包文件夹与字幕根文件夹，列出全部可匹配条目 */
export function scanLocalSubtitles(): LocalSubtitlesResult {
  const cfg = readConfig()
  const zipFolder = cfg.lrcZipFolder
  const lrcFolder = cfg.lrcFolder
  const zipExists = !!zipFolder && existsSync(zipFolder)
  const folderExists = !!lrcFolder && existsSync(lrcFolder)
  const entries: LocalSubtitleEntry[] = []

  if (zipExists) {
    let zips: string[] = []
    try {
      zips = readdirSync(zipFolder).filter((f) => /\.zip$/i.test(f))
    } catch {
      zips = []
    }
    for (const f of zips) {
      try {
        const zip = readZip(readFileSync(join(zipFolder, f)))
        const files = zip.entries
          .filter(
            (e) =>
              !e.name.endsWith('/') &&
              SUB_EXT.test(e.name) &&
              !e.name.includes('__MACOSX') &&
              !e.name.split('/').pop()!.startsWith('.')
          )
          .map((e) => e.name)
          .sort((a, b) => a.localeCompare(b, 'zh-CN'))
        if (files.length > 0) {
          entries.push({
            name: f.replace(/\.zip$/i, ''),
            rj: displayRj(f),
            source: 'zip',
            files
          })
        }
      } catch {
        // 跳过损坏或无法解析的压缩包
      }
    }
  }

  if (folderExists) {
    let dirs: string[] = []
    try {
      dirs = readdirSync(lrcFolder).filter((f) => {
        try {
          return statSync(join(lrcFolder, f)).isDirectory()
        } catch {
          return false
        }
      })
    } catch {
      dirs = []
    }
    for (const d of dirs) {
      try {
        const files = readdirSync(join(lrcFolder, d))
          .filter((f) => SUB_EXT.test(f))
          .sort((a, b) => a.localeCompare(b, 'zh-CN'))
        if (files.length > 0) {
          entries.push({
            name: d,
            rj: displayRj(d),
            source: 'folder',
            files
          })
        }
      } catch {
        // 忽略无权限读取的子文件夹
      }
    }
  }

  entries.sort(
    (a, b) =>
      a.rj.localeCompare(b.rj, 'zh-CN') ||
      a.source.localeCompare(b.source) ||
      a.name.localeCompare(b.name, 'zh-CN')
  )

  return {
    ok: true,
    message: '',
    data: { entries, zipFolder, lrcFolder, zipExists, folderExists }
  }
}

/** 读取指定条目的某个字幕文件内容（用于本地字幕页预览） */
export function readLocalSubtitleFile(source: string, name: string, file: string): SubtitleResult {
  const id = (name ?? '').trim()
  const fileName = (file ?? '').trim()
  if (!id || !fileName) return { ok: false, message: '缺少字幕标识' }
  if (id.includes('/') || id.includes('\\') || id.includes('..')) {
    return { ok: false, message: '非法名称' }
  }
  const cfg = readConfig()

  try {
    if (source === 'zip') {
      const dir = cfg.lrcZipFolder
      if (!dir || !existsSync(dir)) return { ok: false, message: '未设置字幕压缩包文件夹' }
      const zipName = readdirSync(dir)
        .filter((f) => /\.zip$/i.test(f))
        .find((f) => f.replace(/\.zip$/i, '') === id)
      if (!zipName) return { ok: false, message: '未找到该字幕压缩包' }
      const zip = readZip(readFileSync(join(dir, zipName)))
      const entry = zip.entries.find((e) => e.name === fileName)
      if (!entry) return { ok: false, message: '压缩包中未找到该字幕文件' }
      return {
        ok: true,
        message: '',
        data: { content: decodeText(zip.extract(entry)), fileName, source: 'zip' }
      }
    }

    if (source === 'folder') {
      const root = cfg.lrcFolder
      if (!root || !existsSync(root)) return { ok: false, message: '未设置字幕根文件夹' }
      if (fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) {
        return { ok: false, message: '非法文件名' }
      }
      const dir = join(root, id)
      if (!existsSync(dir)) return { ok: false, message: '未找到该字幕文件夹' }
      const real = readdirSync(dir).find((f) => f === fileName && SUB_EXT.test(f))
      if (!real) return { ok: false, message: '未找到该字幕文件' }
      return {
        ok: true,
        message: '',
        data: { content: decodeText(readFileSync(join(dir, real))), fileName: real, source: 'folder' }
      }
    }
  } catch (e) {
    return { ok: false, message: `读取失败：${e instanceof Error ? e.message : String(e)}` }
  }

  return { ok: false, message: '未知字幕来源' }
}
