/**
 * 声优名与歌单名的模糊匹配。
 * 归一化：NFKC（全角转半角、平假名/片假名统一）、去空格与标点、大小写统一；
 * 相似度：编辑距离（Levenshtein）归一化到 0~1，超过阈值即命中。
 */

/** 归一化用于比较的字符串 */
export function normalizeName(value: string): string {
  let s = String(value ?? '').trim()
  if (!s) return ''
  try {
    s = s.normalize('NFKC')
  } catch {
    // 环境不支持时跳过
  }
  s = s.toLowerCase()
  // 去掉空白与常见标点 / 后缀符号，保留中日文与字母数字
  s = s.replace(/[\s　·・.,，。、_\-—~～!！''"“”()（）\[\]【】]/g, '')
  return s
}

/** 编辑距离相似度：1 = 完全相同，0 = 完全不同 */
export function similarity(a: string, b: string): number {
  const x = normalizeName(a)
  const y = normalizeName(b)
  if (!x || !y) return 0
  if (x === y) return 1
  // 包含关系直接视为高相似
  if (x.includes(y) || y.includes(x)) return 1
  const max = Math.max(x.length, y.length)
  if (max > 80) return 0

  let prev = Array.from({ length: y.length + 1 }, (_, i) => i)
  let cur = new Array<number>(y.length + 1)
  for (let i = 1; i <= x.length; i++) {
    cur[0] = i
    for (let j = 1; j <= y.length; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
    }
    const tmp = prev
    prev = cur
    cur = tmp
  }
  return 1 - prev[y.length] / max
}

/** 默认相似度阈值：0.72 能容忍别名、缩写、轻微错别字，又不至于太宽松 */
export const DEFAULT_SIMILARITY_THRESHOLD = 0.72

/**
 * 声优名是否匹配歌单名（歌单名 + 该歌单绑定的别名）。
 * 命中条件：归一化后包含，或相似度 >= threshold。
 */
export function vaMatchesPlaylist(
  va: string,
  playlistName: string,
  aliases: string[] = [],
  threshold = DEFAULT_SIMILARITY_THRESHOLD
): boolean {
  const v = normalizeName(va)
  if (!v) return false
  const candidates = [playlistName, ...aliases]
  for (const c of candidates) {
    const n = normalizeName(c)
    if (!n) continue
    if (n.includes(v) || v.includes(n)) return true
    if (similarity(v, n) >= threshold) return true
  }
  return false
}
