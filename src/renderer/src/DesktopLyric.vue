<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { DesktopLyricPayload, LyricStyle, LyricWindowState } from '../../shared/types'
import { ICONS } from './icons'

const payload = ref<DesktopLyricPayload>({
  current: '',
  next: '',
  hint: '还没有正在播放的作品',
  playing: false
})
const winState = ref<LyricWindowState>({ visible: true, locked: false })
const style = ref<LyricStyle>({ color: '#a9c6ff', nextColor: '#b9c2d0', bgOpacity: 58, fontSize: 21 })
/** 歌词字号取样式设置（固定值），不再随窗口高度缩放 */
const fontSize = computed(() => style.value.fontSize ?? 21)
let offData: (() => void) | undefined
let offState: (() => void) | undefined
let offStyle: (() => void) | undefined

// 单列显示：只显示当前一句，不再显示下一行
const isHint = computed(() => !payload.value.current)
const mainLine = computed(
  () => payload.value.current || payload.value.hint || '还没有正在播放的作品'
)

const mainColor = computed(() => style.value.color || '#a9c6ff')
const mainGlow = computed(() => hexToRgba(mainColor.value, 0.35))
const glassBg = computed(() => `rgba(10, 13, 20, ${(style.value.bgOpacity ?? 58) / 100})`)

/** 用 Canvas 测量文字宽度，长句自动缩小字号以完整显示，不被截断或遮挡 */
const availWidth = ref(600)
let measureCtx: CanvasRenderingContext2D | null = null
const fittedFontSize = computed(() => {
  const text = mainLine.value
  if (!text || !measureCtx) return fontSize.value
  measureCtx.font = `600 ${fontSize.value}px "Microsoft YaHei UI", "Microsoft YaHei", sans-serif`
  const w = measureCtx.measureText(text).width
  if (w <= 0) return fontSize.value
  const fit = Math.floor((fontSize.value * availWidth.value) / w)
  return Math.max(12, Math.min(fontSize.value, fit))
})

function updateAvailWidth(): void {
  // 左右内边距 + 右侧工具栏预留，避免文字被工具按钮 / 拖拽手柄遮挡
  availWidth.value = Math.max(80, window.innerWidth - 156)
}

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex || '')
  if (!m) return `rgba(138,180,255,${alpha})`
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${alpha})`
}

onMounted(async () => {
  try {
    measureCtx = document.createElement('canvas').getContext('2d')
  } catch {
    measureCtx = null
  }
  updateAvailWidth()
  window.addEventListener('resize', updateAvailWidth)
  try {
    const p = await window.api.lyric.getPayload()
    if (p) payload.value = p
    const s = await window.api.lyric.getState()
    if (s) winState.value = s
    const st = await window.api.lyric.getStyle()
    if (st) style.value = st
  } catch {
    // 忽略初始化失败
  }
  offData = window.api.lyric.onData((p) => {
    payload.value = p
  })
  offState = window.api.lyric.onState((s) => {
    winState.value = s
  })
  offStyle = window.api.lyric.onStyle((s) => {
    style.value = s
  })
})

onBeforeUnmount(() => {
  offData?.()
  offState?.()
  offStyle?.()
  window.removeEventListener('resize', updateAvailWidth)
  stopResize()
})

async function lock(): Promise<void> {
  try {
    winState.value = await window.api.lyric.setLocked(true)
  } catch {
    // 忽略
  }
}

async function close(): Promise<void> {
  try {
    winState.value = await window.api.lyric.close()
  } catch {
    // 忽略
  }
}

/** 播放控制：转发到主窗口的 usePlayer（与托盘 / 快捷键同一条命令链路） */
async function control(cmd: 'toggle-play' | 'prev' | 'next'): Promise<void> {
  try {
    await window.api.lyric.control(cmd)
  } catch {
    // 忽略
  }
}

/* ---------- 拖拽调整大小 ---------- */
const resizing = ref(false)
let startX = 0
let startY = 0
let startW = 0
let startH = 0
let lastW = 0
let lastH = 0

function startResize(e: PointerEvent): void {
  if (winState.value.locked) return
  e.preventDefault()
  e.stopPropagation()
  resizing.value = true
  startX = e.clientX
  startY = e.clientY
  startW = window.innerWidth
  startH = window.innerHeight
  lastW = startW
  lastH = startH
  window.addEventListener('pointermove', onResizeMove)
  window.addEventListener('pointerup', onResizeUp)
}

function onResizeMove(e: PointerEvent): void {
  if (!resizing.value) return
  const w = Math.min(2400, Math.max(360, startW + (e.clientX - startX)))
  const h = Math.min(600, Math.max(72, startH + (e.clientY - startY)))
  lastW = w
  lastH = h
  // 字号固定，不随窗口高度缩放（由设置里的歌词字号控制）
  try {
    void window.api.lyric.resize(w, h, false)
  } catch {
    // 忽略
  }
  // 窗口尺寸变化后重新测量可用宽度
  requestAnimationFrame(updateAvailWidth)
}

function onResizeUp(): void {
  if (!resizing.value) return
  stopResize()
  try {
    void window.api.lyric.resize(lastW, lastH, true)
  } catch {
    // 忽略
  }
}

function stopResize(): void {
  resizing.value = false
  window.removeEventListener('pointermove', onResizeMove)
  window.removeEventListener('pointerup', onResizeUp)
}
</script>

<template>
  <div class="ly-root" :class="{ locked: winState.locked }">
    <div class="ly-glass" :style="{ background: glassBg }">
      <div class="ly-texts">
        <div
          class="ly-cur"
          :class="{ hint: isHint }"
          :style="
            isHint
              ? {}
              : { color: mainColor, fontSize: fittedFontSize + 'px', textShadow: `0 2px 16px ${mainGlow}` }
          "
        >
          {{ mainLine }}
        </div>
      </div>
      <!-- 播放控制：上一首 / 播放暂停 / 下一首，hover 显示，锁定时隐藏 -->
      <div v-if="!winState.locked && !isHint" class="ly-controls">
        <button type="button" class="ly-ctrl" title="上一首" @click="control('prev')">
          <span v-html="ICONS.prev"></span>
        </button>
        <button
          type="button"
          class="ly-ctrl ly-ctrl-main"
          :title="payload.playing ? '暂停' : '播放'"
          @click="control('toggle-play')"
        >
          <span v-html="payload.playing ? ICONS.pause : ICONS.play"></span>
        </button>
        <button type="button" class="ly-ctrl" title="下一首" @click="control('next')">
          <span v-html="ICONS.next"></span>
        </button>
      </div>
      <div v-if="!winState.locked" class="ly-tools">
        <button type="button" class="ly-btn" title="锁定（鼠标穿透）" @click="lock">
          <span v-html="ICONS.lock"></span>
        </button>
        <button type="button" class="ly-btn" title="隐藏桌面歌词" @click="close">
          <span v-html="ICONS.closeX"></span>
        </button>
      </div>
      <div v-else class="ly-locked-hint">已锁定 · Ctrl+Alt+L 解锁</div>
      <!-- 右下角拖拽手柄：调整歌词框大小 -->
      <div
        v-if="!winState.locked"
        class="ly-resize"
        title="拖拽调整歌词框大小"
        @pointerdown="startResize"
      >
        <svg viewBox="0 0 12 12" width="12" height="12">
          <path d="M11 3 3 11M11 7 7 11M11 11h0" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round" />
        </svg>
      </div>
    </div>
  </div>
</template>

<style>
html,
body,
#app {
  background: transparent !important;
  overflow: hidden;
}

body {
  user-select: none;
}
</style>

<style scoped>
.ly-root {
  width: 100vw;
  height: 100vh;
  display: flex;
  align-items: stretch;
  justify-content: stretch;
  -webkit-app-region: drag;
}
.ly-glass {
  position: relative;
  width: 100%;
  height: 100%;
  padding: 10px 26px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 0;
  background: rgba(10, 13, 20, 0.58);
  border: 0;
  box-shadow: none;
  backdrop-filter: blur(22px) saturate(150%);
  -webkit-backdrop-filter: blur(22px) saturate(150%);
}
.ly-texts {
  width: 100%;
  flex: 1;
  min-width: 0;
  text-align: center;
  padding: 0 44px;
}
.ly-cur {
  font-size: 21px;
  font-weight: 600;
  letter-spacing: 0.5px;
  color: var(--accent-strong);
  /* 单列完整显示：字号已按宽度自动缩放；极端长句再折行，绝不截断或遮挡 */
  overflow-wrap: anywhere;
  word-break: break-word;
  line-height: 1.5;
}
.ly-cur.hint {
  font-size: 14px;
  font-weight: 400;
  color: var(--text-2);
  text-shadow: none;
  letter-spacing: 0.6px;
}
.ly-controls {
  position: absolute;
  left: 50%;
  bottom: 4px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 6px;
  border-radius: 9px;
  background: rgba(10, 13, 20, 0.55);
  border: 1px solid rgba(255, 255, 255, 0.1);
  opacity: 0;
  transition: opacity 0.15s;
  -webkit-app-region: no-drag;
}
.ly-glass:hover .ly-controls {
  opacity: 1;
}
.ly-ctrl {
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-2);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  padding: 0;
  transition: background 0.15s, color 0.15s;
}
.ly-ctrl:hover {
  background: rgba(255, 255, 255, 0.12);
  color: var(--text);
}
.ly-ctrl-main {
  width: 28px;
  height: 28px;
  color: var(--text);
}
.ly-ctrl :deep(svg) {
  width: 14px;
  height: 14px;
}
.ly-ctrl-main :deep(svg) {
  width: 16px;
  height: 16px;
}
.ly-tools {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  display: flex;
  gap: 2px;
  padding: 3px;
  border-radius: 9px;
  background: rgba(10, 13, 20, 0.55);
  border: 1px solid rgba(255, 255, 255, 0.1);
  opacity: 0;
  transition: opacity 0.15s;
  -webkit-app-region: no-drag;
}
.ly-glass:hover .ly-tools {
  opacity: 1;
}
.ly-btn {
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-2);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  padding: 0;
  transition: background 0.15s, color 0.15s;
}
.ly-btn:hover {
  background: rgba(255, 255, 255, 0.12);
  color: var(--text);
}
.ly-locked-hint {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  font-size: 10px;
  color: rgba(237, 241, 247, 0.38);
  letter-spacing: 0.3px;
  white-space: nowrap;
}
.ly-resize {
  position: absolute;
  right: 2px;
  bottom: 2px;
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  border-radius: 6px;
  color: rgba(255, 255, 255, 0.5);
  cursor: nwse-resize;
  -webkit-app-region: no-drag;
  opacity: 0;
  transition: opacity 0.15s, background 0.15s;
}
.ly-glass:hover .ly-resize {
  opacity: 1;
}
.ly-resize:hover {
  background: rgba(255, 255, 255, 0.1);
  color: #fff;
}
</style>
