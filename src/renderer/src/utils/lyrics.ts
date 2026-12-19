export interface LyricWord {
  text: string
  time: number
  end: number
}

export interface LyricLine {
  /** 开始时间（秒） */
  time: number
  text: string
  /** 增强 LRC 的逐字时间戳，普通歌词没有 */
  words?: LyricWord[]
}

export interface ParsedLyrics {
  format: 'vtt' | 'lrc' | 'plain'
  lines: LyricLine[]
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
}

function cleanText(s: string): string {
  return decodeEntities(s.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()
}

/** 解析时间戳：HH:MM:SS.mmm / MM:SS.mmm / MM:SS,mmm 等 */
function parseTimestamp(input: string): number {
  const m = input
    .trim()
    .match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/)
  if (!m) return NaN
  const hours = m[1] ? parseInt(m[1], 10) : 0
  const minutes = parseInt(m[2], 10)
  const seconds = parseInt(m[3], 10)
  const frac = m[4] ? parseInt(m[4].padEnd(3, '0'), 10) / 1000 : 0
  return hours * 3600 + minutes * 60 + seconds + frac
}

/** 同一时间点的多行合并为一行（常见于原文+翻译双行字幕） */
function mergeSameTime(lines: LyricLine[]): LyricLine[] {
  const sorted = [...lines].sort((a, b) => a.time - b.time)
  const merged: LyricLine[] = []
  for (const line of sorted) {
    const last = merged[merged.length - 1]
    if (last && Math.abs(last.time - line.time) < 0.01) {
      if (!last.text.includes(line.text)) last.text = `${last.text} / ${line.text}`
    } else {
      merged.push({ ...line })
    }
  }
  return merged
}

function parseVtt(text: string): LyricLine[] {
  const out: LyricLine[] = []
  const blocks = text.split(/\n{2,}/)
  for (const block of blocks) {
    const rows = block.split('\n')
    const timeIdx = rows.findIndex((r) => r.includes('-->'))
    if (timeIdx < 0) continue
    const timing = rows[timeIdx]
    const startPart = timing.split('-->')[0]?.trim() ?? ''
    const start = parseTimestamp(startPart)
    if (!Number.isFinite(start)) continue
    const textLines = rows
      .slice(timeIdx + 1)
      .map(cleanText)
      .filter(Boolean)
    if (textLines.length === 0) continue
    out.push({ time: start, text: textLines.join(' ') })
  }
  return mergeSameTime(out)
}

/** 解析增强 LRC 的逐字时间戳：[00:12.00]前[00:12.50]后[00:13.00] */
function parseEnhancedWords(rest: string, offsetSec: number): LyricWord[] | null {
  const re = /\[(\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?)\]/g
  const matches = Array.from(rest.matchAll(re))
  if (matches.length < 2) return null
  const words: LyricWord[] = []
  for (let i = 0; i < matches.length - 1; i += 1) {
    const start = parseTimestamp(matches[i][1]) + offsetSec
    const end = parseTimestamp(matches[i + 1][1]) + offsetSec
    const from = (matches[i].index ?? 0) + matches[i][0].length
    const to = matches[i + 1].index ?? rest.length
    const piece = cleanText(rest.slice(from, to))
    if (!piece || !Number.isFinite(start) || !Number.isFinite(end)) continue
    words.push({ text: piece, time: start, end })
  }
  return words.length > 0 ? words : null
}

function parseLrc(text: string): LyricLine[] {
  const out: LyricLine[] = []
  let offsetSec = 0
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()
    if (!line) continue
    const offsetMatch = line.match(/^\[offset:\s*([+-]?\d+)\s*\]$/i)
    if (offsetMatch) {
      offsetSec = parseInt(offsetMatch[1], 10) / 1000
      continue
    }
    const times: number[] = []
    let rest = line
    for (;;) {
      const m = rest.match(/^\[(\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?)\]/)
      if (!m) break
      const t = parseTimestamp(m[1])
      if (Number.isFinite(t)) times.push(t)
      rest = rest.slice(m[0].length)
    }
    if (times.length === 0) continue
    const words = parseEnhancedWords(rest, offsetSec)
    const textStr = words ? words.map((w) => w.text).join('') : cleanText(rest)
    if (!textStr) continue
    for (const t of times) {
      out.push({ time: Math.max(0, t + offsetSec), text: textStr, ...(words ? { words } : {}) })
    }
  }
  return mergeSameTime(out)
}

/** 自动识别 VTT / LRC / 纯文本并解析为按时间排序的歌词行 */
export function parseSubtitle(raw: string): ParsedLyrics {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (/^\s*WEBVTT/m.test(text) || /-->/.test(text)) {
    return { format: 'vtt', lines: parseVtt(text) }
  }
  if (/\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/.test(text)) {
    return { format: 'lrc', lines: parseLrc(text) }
  }
  const plain = cleanText(text)
  return { format: 'plain', lines: plain ? [{ time: 0, text: plain }] : [] }
}

/** 二分查找当前时间对应的歌词行下标，不存在时返回 -1 */
export function findActiveLine(lines: LyricLine[], time: number): number {
  if (lines.length === 0) return -1
  let lo = 0
  let hi = lines.length - 1
  let ans = -1
  const target = time + 0.2
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].time <= target) {
      ans = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return ans
}
