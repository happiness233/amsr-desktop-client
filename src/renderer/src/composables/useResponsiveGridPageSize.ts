import { computed, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'

export interface ResponsiveGridOptions {
  /** 卡片最小列宽，与 CSS `grid-template-columns: repeat(auto-fill, minmax(...))` 保持一致 */
  minCardWidth: number
  /** 卡片间距（行列相同） */
  gap: number
  /** 封面下方文字区高度估算（px），用于估算一屏可放几行 */
  cardInfoHeight: number
  /** 网格上方头部区域高度估算（px） */
  headerOffset?: number
  /** 每页数量上下限（服务端单页上限 48） */
  min?: number
  max?: number
  minRows?: number
}

/**
 * 根据滚动容器的实际宽高，计算卡片网格每页应显示的条数（列数 × 一屏行数），
 * 使窗口放大 / 缩小时自动铺满。
 */
export function useResponsiveGridPageSize(
  container: Ref<HTMLElement | null>,
  options: ResponsiveGridOptions
): { columns: Ref<number>; rows: Ref<number>; pageSize: Ref<number>; measure: () => void } {
  const {
    minCardWidth,
    gap,
    cardInfoHeight,
    headerOffset = 0,
    min = 1,
    max = 48,
    minRows = 1
  } = options

  const columns = ref(1)
  const rows = ref(minRows)
  const pageSize = computed(() => Math.min(max, Math.max(min, columns.value * rows.value)))

  function measure(): void {
    const el = container.value
    if (!el) return
    const style = getComputedStyle(el)
    const paddingX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0)
    const width = el.clientWidth - paddingX
    const height = el.clientHeight
    if (width <= 0 || height <= 0) return

    const cols = Math.max(1, Math.floor((width + gap) / (minCardWidth + gap)))
    const colWidth = (width - (cols - 1) * gap) / cols
    const cardHeight = colWidth + cardInfoHeight
    const usableHeight = Math.max(cardHeight, height - headerOffset)
    const fitRows = Math.max(minRows, Math.ceil((usableHeight + gap) / (cardHeight + gap)))

    columns.value = cols
    rows.value = fitRows
  }

  let observer: ResizeObserver | null = null

  function observe(el: HTMLElement | null): void {
    if (observer) {
      observer.disconnect()
      observer = null
    }
    if (!el) return
    observer = new ResizeObserver(() => measure())
    observer.observe(el)
  }

  onMounted(() => {
    measure()
    observe(container.value)
  })

  watch(container, (el) => {
    observe(el)
    measure()
  })

  onBeforeUnmount(() => {
    observer?.disconnect()
    observer = null
  })

  return { columns, rows, pageSize, measure }
}
