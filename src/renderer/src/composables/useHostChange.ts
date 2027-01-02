/**
 * 域名切换事件与数据代次。
 * - 切换前发出 happiear:host-changing（播放器等可借此立即保存当前进度）；
 * - 切换完成后发出 happiear:host-changed，各页面按「当前页码 / 筛选条件」在新域名下原地刷新；
 * - hostEpoch 用于丢弃切换前发出、切换后才返回的旧域名响应，避免覆盖新数据。
 */
let epoch = 0

export function hostEpoch(): number {
  return epoch
}

export function emitHostChanging(): void {
  window.dispatchEvent(new Event('happiear:host-changing'))
}

export function emitHostChanged(): void {
  epoch += 1
  window.dispatchEvent(new Event('happiear:host-changed'))
}

export function onHostChanged(cb: () => void): () => void {
  const listener = (): void => {
    cb()
  }
  window.addEventListener('happiear:host-changed', listener)
  return () => window.removeEventListener('happiear:host-changed', listener)
}
