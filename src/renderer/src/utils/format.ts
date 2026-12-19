/** 把秒数格式化为 m:ss 或 h:mm:ss */
export function formatTime(input: number): string {
  if (!Number.isFinite(input) || input <= 0) return '0:00'
  const total = Math.floor(input)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

/** 把作品发售日期（通常为 YYYY-MM-DD 或 ISO 字符串）规范成 YYYY-MM-DD，空值返回空串 */
export function formatRelease(input: string | null | undefined): string {
  const s = (input ?? '').trim()
  if (!s) return ''
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  return s
}
