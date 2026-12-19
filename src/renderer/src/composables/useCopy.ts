import { ref } from 'vue'

/** 全局复制提示（App.vue 挂载一个 AppToast 显示） */
const toastText = ref('')
let toastTimer: ReturnType<typeof setTimeout> | undefined

/** 全局提示：任意组件可调用，App.vue 挂载 AppToast 显示 */
function showToast(text: string): void {
  toastText.value = text
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastText.value = ''
  }, 1800)
}

/** 复制文本到剪贴板，label 用于提示文案 */
async function copyText(text: string, label: string): Promise<void> {
  const value = String(text ?? '').trim()
  if (!value) return
  try {
    const res = await window.api.app.copy(value)
    showToast(res.ok ? `已复制${label ? `：${label}` : ''}` : res.message || '复制失败')
  } catch {
    showToast('复制失败')
  }
}

export function useCopy() {
  return { toastText, copyText, showToast }
}
