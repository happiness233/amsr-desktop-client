import { onBeforeUnmount, onMounted, reactive } from 'vue'
import type { LyricStyle } from '../../../shared/types'

/** 应用内与桌面歌词共享的配色，来自配置，设置页保存后实时更新 */
const style = reactive<LyricStyle>({ color: '#a9c6ff', nextColor: '#b9c2d0', bgOpacity: 58, fontSize: 21 })

export function useLyricStyle() {
  let offStyle: (() => void) | undefined

  onMounted(async () => {
    try {
      const s = await window.api.lyric.getStyle()
      if (s) {
        style.color = s.color
        style.nextColor = s.nextColor
      }
    } catch {
      // 忽略
    }
    offStyle = window.api.lyric.onStyle((s) => {
      style.color = s.color
      style.nextColor = s.nextColor
    })
  })

  onBeforeUnmount(() => {
    offStyle?.()
  })

  return { style }
}
