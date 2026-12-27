<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { LyricWindowState } from '../../../shared/types'
import { ICONS } from '../icons'
import { usePlayer } from '../composables/usePlayer'
import { useLyrics } from '../composables/useLyrics'
import { useSession } from '../composables/useSession'
import { formatTime } from '../utils/format'

const props = withDefaults(
  defineProps<{ mini?: boolean; alwaysOnTop?: boolean }>(),
  { mini: false, alwaysOnTop: false }
)
const emit = defineEmits<{
  (e: 'open-nowplaying'): void
  (e: 'toggle-mini'): void
  (e: 'toggle-always-on-top'): void
}>()

const { state: session } = useSession()
const player = usePlayer()
const ps = player.state
// 初始化歌词加载与桌面歌词推送
useLyrics()

/* ---------- 桌面歌词窗口 ---------- */
const lyricWin = reactive<LyricWindowState>({ visible: false, locked: false })
let offLyricState: (() => void) | undefined

onMounted(async () => {
  try {
    Object.assign(lyricWin, await window.api.lyric.getState())
  } catch {
    // 忽略
  }
  offLyricState = window.api.lyric.onState((s) => {
    Object.assign(lyricWin, s)
  })
})
onBeforeUnmount(() => {
  offLyricState?.()
})

async function toggleDesktopLyric(): Promise<void> {
  try {
    Object.assign(lyricWin, await window.api.lyric.toggle())
  } catch {
    // 忽略
  }
}
async function toggleLyricLock(): Promise<void> {
  try {
    Object.assign(lyricWin, await window.api.lyric.setLocked(!lyricWin.locked))
  } catch {
    // 忽略
  }
}

const hasTrack = computed(() => !!ps.current)
const masked = computed(() => session.nonPrivate)
const thumbBroken = ref(false)

watch(
  () => ps.current?.key,
  () => {
    thumbBroken.value = false
  }
)

const titleText = computed(() => {
  if (!ps.current) return '还没有正在播放的作品'
  if (masked.value) return '名称已隐藏'
  return ps.current.title
})

const subText = computed(() => {
  if (ps.error) return ps.error
  if (ps.loading) return '加载中…'
  if (!ps.current) return '从「全部」挑一个作品开始'
  if (ps.resumedFrom > 1) return `已从 ${formatTime(ps.resumedFrom)} 续播`
  if (masked.value) return '非私人模式'
  const work = ps.work
  if (work && work.title) return work.circle ? `${work.circle} · ${work.title}` : work.title
  return ''
})

/* ---------- 进度条 ---------- */
const trackEl = ref<HTMLElement | null>(null)
const dragging = ref(false)
const dragRatio = ref(0)

const progressRatio = computed(() => {
  if (!ps.current) return 0
  if (dragging.value) return dragRatio.value
  const dur = ps.duration || ps.current.duration || 0
  return dur > 0 ? Math.min(1, ps.currentTime / dur) : 0
})
const timeCurrent = computed(() => (ps.current ? formatTime(ps.currentTime) : '0:00'))
const timeTotal = computed(() => formatTime(ps.duration || ps.current?.duration || 0))

function ratioFromClientX(clientX: number): number {
  const el = trackEl.value
  if (!el) return 0
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0) return 0
  return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
}

function onProgressDown(e: PointerEvent): void {
  if (!ps.current) return
  const el = trackEl.value
  if (!el) return
  dragging.value = true
  dragRatio.value = ratioFromClientX(e.clientX)
  el.setPointerCapture(e.pointerId)
}
function onProgressMove(e: PointerEvent): void {
  if (!dragging.value) return
  dragRatio.value = ratioFromClientX(e.clientX)
}
function onProgressUp(e: PointerEvent): void {
  if (!dragging.value) return
  dragging.value = false
  const dur = ps.duration || ps.current?.duration || 0
  if (dur > 0) player.seek(dragRatio.value * dur)
  const el = trackEl.value
  if (el && el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
}

/* ---------- 音量 ---------- */
const volEl = ref<HTMLElement | null>(null)
const volDragging = ref(false)
/** 音量条按 0~200% 显示，100% 位于轨道中点 */
const MAX_VOL = 2
const volRatio = computed(() => (ps.muted ? 0 : ps.volume / MAX_VOL))
const volPercent = computed(() => Math.round((ps.muted ? 0 : ps.volume) * 100))

function volFromClientX(clientX: number): number {
  const el = volEl.value
  if (!el) return 0
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0) return 0
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
  return ratio * MAX_VOL
}
function onVolDown(e: PointerEvent): void {
  const el = volEl.value
  if (!el) return
  volDragging.value = true
  el.setPointerCapture(e.pointerId)
  player.setVolume(volFromClientX(e.clientX))
}
function onVolMove(e: PointerEvent): void {
  if (!volDragging.value) return
  player.setVolume(volFromClientX(e.clientX))
}
function onVolUp(e: PointerEvent): void {
  if (!volDragging.value) return
  volDragging.value = false
  const el = volEl.value
  if (el && el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
}

const repeatTitle = computed(() => {
  if (ps.repeat === 'all') return '列表循环（点击切换为单曲循环）'
  if (ps.repeat === 'one') return '单曲循环（点击关闭循环）'
  return '循环已关闭（点击开启列表循环）'
})

const rateText = computed(() => {
  const r = ps.rate
  return `${r === 1 ? '1.0' : r.toFixed(2).replace(/0$/, '')}x`
})

/* ---------- 睡眠定时 ---------- */
const sleepOpen = ref(false)
const sleepEl = ref<HTMLElement | null>(null)
const sleepBtnEl = ref<HTMLElement | null>(null)
const sleepOptions = [15, 30, 45, 60, 90]
const sleepText = computed(() => {
  if (!ps.sleepUntil) return '睡眠'
  const m = Math.floor(ps.sleepRemaining / 60)
  const s = ps.sleepRemaining % 60
  return `${m}:${String(s).padStart(2, '0')}`
})

function toggleSleep(): void {
  sleepOpen.value = !sleepOpen.value
  if (sleepOpen.value) queueOpen.value = false
}

function chooseSleep(minutes: number | null): void {
  player.setSleepTimer(minutes)
  sleepOpen.value = false
}

/* ---------- 收藏当前作品 ---------- */
const favorited = ref(false)
const favBusy = ref(false)
const favTip = ref('')
let favTipTimer: ReturnType<typeof setTimeout> | undefined

async function refreshFavorite(): Promise<void> {
  const id = ps.work?.id
  if (!id) {
    favorited.value = false
    return
  }
  try {
    const res = await window.api.favorites.ids(true)
    favorited.value = (res.data ?? []).map(String).includes(String(id))
  } catch {
    favorited.value = false
  }
}

function showFavTip(text: string): void {
  favTip.value = text
  if (favTipTimer) clearTimeout(favTipTimer)
  favTipTimer = setTimeout(() => {
    favTip.value = ''
  }, 2200)
}

async function toggleFavorite(): Promise<void> {
  const id = ps.work?.id
  if (!id || favBusy.value) return
  favBusy.value = true
  try {
    const res = await window.api.favorites.set(String(id), favorited.value ? null : 5)
    if (res.ok) {
      favorited.value = !favorited.value
      showFavTip(favorited.value ? '已加入我的收藏' : '已取消收藏')
    } else {
      showFavTip(res.message || '操作失败')
    }
  } catch (e) {
    showFavTip(e instanceof Error ? e.message : String(e))
  } finally {
    favBusy.value = false
  }
}

watch(() => ps.work?.id, () => void refreshFavorite(), { immediate: true })
// 详情页 / 收藏页改动收藏后同步播放条心形按钮
let offFavChanged: (() => void) | undefined

/* ---------- 播放队列 ---------- */
const queueOpen = ref(false)
const queueEl = ref<HTMLElement | null>(null)
const queueBtnEl = ref<HTMLElement | null>(null)

function toggleQueue(): void {
  queueOpen.value = !queueOpen.value
}

function onDocumentPointer(e: PointerEvent): void {
  const target = e.target as Node
  if (queueOpen.value) {
    if (queueEl.value?.contains(target) || queueBtnEl.value?.contains(target)) return
    queueOpen.value = false
  }
  if (sleepOpen.value) {
    if (sleepEl.value?.contains(target) || sleepBtnEl.value?.contains(target)) return
    sleepOpen.value = false
  }
}

function onGlobalKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    queueOpen.value = false
    sleepOpen.value = false
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointer)
  document.addEventListener('keydown', onGlobalKey)
  offFavChanged = window.api.works.onSameEditionChanged(() => void refreshFavorite())
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointer)
  document.removeEventListener('keydown', onGlobalKey)
  offFavChanged?.()
  if (favTipTimer) clearTimeout(favTipTimer)
})
</script>

<template>
  <footer class="player" :class="{ mini: props.mini }">
    <div class="now">
      <button type="button" class="now-main" title="打开歌词页" @click="emit('open-nowplaying')">
        <div class="thumb" :class="{ masked: masked && hasTrack }">
          <template v-if="masked && hasTrack">
            <span v-html="ICONS.eyeOff"></span>
          </template>
          <template v-else-if="hasTrack && ps.work?.cover && !thumbBroken">
            <img :src="ps.work.cover" alt="" referrerpolicy="no-referrer" @error="thumbBroken = true" />
          </template>
          <template v-else>
            <span v-html="ICONS.music"></span>
          </template>
        </div>
        <div class="meta">
          <div class="t" :class="{ masked: masked && hasTrack }">{{ titleText }}</div>
          <div class="a" :class="{ error: !!ps.error, masked: masked && hasTrack && !ps.error }">
            {{ subText }}
          </div>
        </div>
      </button>
      <button
        type="button"
        class="icon-btn fav-btn"
        :class="{ on: favorited }"
        :title="favorited ? '取消收藏当前作品' : '加入我的收藏'"
        :disabled="!hasTrack || favBusy"
        @click="toggleFavorite"
        v-html="ICONS.heart"
      ></button>
      <transition name="fav-tip">
        <span v-if="favTip" class="fav-tip">{{ favTip }}</span>
      </transition>
    </div>

    <div class="controls">
      <div class="ctrl-row">
        <button
          type="button"
          class="ctrl-btn"
          :class="{ on: ps.shuffle }"
          :title="ps.shuffle ? '随机播放：开' : '随机播放：关'"
          :disabled="!hasTrack"
          @click="player.toggleShuffle()"
        >
          <span v-html="ICONS.shuffle"></span>
        </button>
        <button
          type="button"
          class="ctrl-btn"
          title="上一首"
          :disabled="!hasTrack"
          @click="player.prev()"
        >
          <span v-html="ICONS.prev"></span>
        </button>
        <button
          type="button"
          class="play-main"
          :title="ps.playing ? '暂停' : '播放'"
          :disabled="!hasTrack"
          @click="player.togglePlay()"
        >
          <span v-html="ps.playing ? ICONS.pause : ICONS.play"></span>
        </button>
        <button
          type="button"
          class="ctrl-btn"
          title="下一首"
          :disabled="!hasTrack"
          @click="player.next(true)"
        >
          <span v-html="ICONS.next"></span>
        </button>
        <button
          type="button"
          class="ctrl-btn repeat-btn"
          :class="{ on: ps.repeat !== 'off' }"
          :title="repeatTitle"
          :disabled="!hasTrack"
          @click="player.cycleRepeat()"
        >
          <span v-html="ICONS.repeat"></span>
          <em v-if="ps.repeat === 'one'" class="rep-one">1</em>
        </button>
      </div>
      <div class="progress">
        <span class="time">{{ timeCurrent }}</span>
        <div
          ref="trackEl"
          class="track"
          :class="{ disabled: !hasTrack }"
          @pointerdown="onProgressDown"
          @pointermove="onProgressMove"
          @pointerup="onProgressUp"
          @pointercancel="onProgressUp"
        >
          <div class="rail">
            <div class="fill" :style="{ width: progressRatio * 100 + '%' }"></div>
            <div class="knob" :style="{ left: progressRatio * 100 + '%' }"></div>
          </div>
        </div>
        <span class="time">{{ timeTotal }}</span>
      </div>
    </div>

    <div class="player-right">
      <button
        type="button"
        class="mini-chip"
        :class="{ active: props.mini }"
        :title="props.mini ? '退出迷你播放器' : '切换迷你播放器'"
        @click="emit('toggle-mini')"
      >
        迷你
      </button>
      <button
        type="button"
        class="rate-chip"
        :title="`播放速度：${rateText}（点击切换）`"
        @click="player.cycleRate()"
      >
        {{ rateText }}
      </button>
      <button
        v-if="ps.current && (ps.current.lowUrl || ps.current.streamUrl)"
        type="button"
        class="rate-chip quality-chip"
        :class="{ active: ps.usingLow, no: !ps.current.lowUrl }"
        :disabled="!ps.current.lowUrl"
        :title="ps.current.lowUrl ? (ps.usingLow ? '当前低质流，点击切回高质' : '当前高质流，点击切换低质') : '该音轨只有高质流'"
        @click="player.setQuality(!ps.usingLow)"
      >
        {{ ps.usingLow ? '低质' : '高质' }}
      </button>
      <button
        ref="sleepBtnEl"
        type="button"
        class="sleep-chip"
        :class="{ active: !!ps.sleepUntil }"
        :title="ps.sleepUntil ? `睡眠定时剩余 ${sleepText}，点击修改` : '睡眠定时'"
        @click="toggleSleep"
      >
        {{ sleepText }}
      </button>
      <button
        type="button"
        class="lyric-chip"
        :class="{ active: lyricWin.visible }"
        :title="lyricWin.visible ? '隐藏桌面歌词' : '显示桌面歌词（透明置顶）'"
        @click="toggleDesktopLyric"
      >
        <span v-html="ICONS.lyric"></span>
        桌面歌词
      </button>
      <button
        v-if="lyricWin.visible"
        type="button"
        class="icon-btn lock-btn"
        :class="{ on: lyricWin.locked }"
        :title="lyricWin.locked ? '解除锁定（恢复鼠标操作）' : '锁定桌面歌词（鼠标穿透）'"
        @click="toggleLyricLock"
      >
        <span v-html="lyricWin.locked ? ICONS.lock : ICONS.unlock"></span>
      </button>
      <button
        ref="queueBtnEl"
        type="button"
        class="icon-btn"
        :class="{ on: queueOpen }"
        :title="queueOpen ? '关闭播放队列' : '播放队列'"
        :disabled="!hasTrack"
        @click="toggleQueue"
        v-html="ICONS.queue"
      ></button>
      <div class="volume">
        <button
          type="button"
          class="icon-btn vol-btn"
          :title="ps.muted || ps.volume === 0 ? '取消静音' : '静音'"
          @click="player.toggleMute()"
          v-html="ICONS.volume"
        ></button>
        <div
          ref="volEl"
          class="vrail"
          :title="`音量 ${volPercent}%（超过 100% 使用增益放大并动态压限，最高 200%）`"
          @pointerdown="onVolDown"
          @pointermove="onVolMove"
          @pointerup="onVolUp"
          @pointercancel="onVolUp"
        >
          <div class="vfill" :style="{ width: volRatio * 100 + '%' }"></div>
          <span class="v-mid" title="100% 推荐音量"></span>
          <span class="vol-dot" :style="{ left: volRatio * 100 + '%' }"></span>
        </div>
        <span class="vol-val" :class="{ boosted: volPercent > 100 }">{{ volPercent }}%</span>
      </div>
    </div>

    <transition name="queue">
      <div v-if="queueOpen && hasTrack" ref="queueEl" class="queue-pop">
        <div class="queue-head">
          <span class="queue-title">播放队列 <em>{{ ps.queue.length }}</em></span>
          <span class="queue-sub">{{ masked ? '名称已隐藏' : ps.work?.title || '' }}</span>
          <button type="button" class="queue-x" title="关闭" @click="queueOpen = false">
            <span v-html="ICONS.closeX"></span>
          </button>
        </div>
        <div class="queue-list">
          <button
            v-for="(t, i) in ps.queue"
            :key="t.key || i"
            type="button"
            class="qrow"
            :class="{ active: i === ps.index }"
            @click="player.playTrack(i)"
          >
            <span class="qi">{{ i + 1 }}</span>
            <span class="qn" :title="masked ? '音轨已隐藏' : t.title">
              {{ masked ? '音轨已隐藏' : t.title }}
            </span>
            <span class="qd">{{ formatTime(t.duration) }}</span>
          </button>
        </div>
        <div class="queue-foot">当前 {{ ps.index + 1 }} / {{ ps.queue.length }} · 点击音轨切换</div>
      </div>
    </transition>

    <transition name="queue">
      <div v-if="sleepOpen" ref="sleepEl" class="sleep-pop">
        <div class="sleep-head">
          <span>睡眠定时</span>
          <button type="button" class="queue-x" title="关闭" @click="sleepOpen = false">
            <span v-html="ICONS.closeX"></span>
          </button>
        </div>
        <div class="sleep-grid">
          <button
            v-for="m in sleepOptions"
            :key="m"
            type="button"
            class="sleep-opt"
            :class="{ active: ps.sleepUntil && Math.round(ps.sleepRemaining / 60) === m }"
            @click="chooseSleep(m)"
          >
            {{ m }} 分钟
          </button>
        </div>
        <button v-if="ps.sleepUntil" type="button" class="sleep-off" @click="chooseSleep(null)">
          关闭定时
        </button>
        <div class="sleep-foot">
          {{ ps.sleepFading ? '正在渐弱停止' : ps.sleepUntil ? `剩余 ${sleepText}` : '到时音量渐弱后自动暂停' }}
        </div>
      </div>
    </transition>
  </footer>
</template>

<style scoped>
.player {
  position: relative;
  z-index: 30;
  flex: 0 0 86px;
  margin: 4px 14px 14px;
  border-radius: 16px;
  background: var(--glass);
  backdrop-filter: blur(28px) saturate(160%);
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.07);
  display: grid;
  grid-template-columns: minmax(200px, 280px) 1fr minmax(200px, 280px);
  align-items: center;
  gap: 20px;
  padding: 0 20px;
}
.player.mini {
  grid-template-columns: minmax(180px, 1fr) minmax(260px, 1.2fr) minmax(220px, 1fr);
  gap: 12px;
  padding: 0 14px;
  backdrop-filter: none;
  background: rgba(14, 18, 28, 0.94);
}
.player.mini .lyric-chip,
.player.mini .lock-btn {
  display: none;
}
.now {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.now-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  border-radius: 12px;
}
.now-main:hover .meta .t {
  color: var(--accent-strong);
}
.thumb {
  position: relative;
  width: 54px;
  height: 54px;
  flex: 0 0 54px;
  border-radius: 11px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: linear-gradient(150deg, rgba(138, 180, 255, 0.14), rgba(255, 255, 255, 0.03));
  color: var(--text-3);
  display: grid;
  place-items: center;
}
.thumb img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.thumb.masked {
  border-style: dashed;
  border-color: rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.03);
}
.thumb :deep(svg) {
  width: 22px;
  height: 22px;
}
.meta {
  min-width: 0;
  flex: 1;
}
.meta .t {
  font-size: 13px;
  font-weight: 500;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.meta .t.masked {
  color: var(--text-2);
  letter-spacing: 0.6px;
  font-weight: 400;
}
.meta .a {
  margin-top: 4px;
  font-size: 11.5px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.meta .a.error {
  color: #ff9ea2;
}
.icon-btn {
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--text-2);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.icon-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.07);
  color: var(--text);
}
.icon-btn:disabled,
.ctrl-btn:disabled,
.play-main:disabled,
.lyric-chip:disabled {
  cursor: default;
  opacity: 0.45;
}
.controls {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.ctrl-row {
  display: flex;
  align-items: center;
  gap: 4px;
}
.ctrl-btn {
  position: relative;
  width: 34px;
  height: 34px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--text-2);
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.ctrl-btn:hover:not(:disabled) {
  color: var(--text);
  background: rgba(255, 255, 255, 0.06);
}
.ctrl-btn.on {
  color: var(--accent);
}
.ctrl-btn .rep-one {
  position: absolute;
  right: 3px;
  top: 3px;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: var(--accent);
  color: var(--accent-ink);
  font-style: normal;
  font-size: 8px;
  font-weight: 700;
  line-height: 11px;
  text-align: center;
}
.play-main {
  width: 38px;
  height: 38px;
  margin: 0 6px;
  border-radius: 50%;
  border: 0;
  cursor: pointer;
  background: var(--text);
  color: var(--accent-ink);
  display: grid;
  place-items: center;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
  transition: transform 0.15s, opacity 0.15s;
}
.play-main:hover:not(:disabled) {
  transform: scale(1.05);
}
.play-main :deep(svg),
.play-main span {
  display: inline-flex;
}
.progress {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
}
.time {
  font-size: 10.5px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
  width: 34px;
  text-align: center;
  flex: 0 0 34px;
}
.track {
  position: relative;
  flex: 1;
  height: 16px;
  display: flex;
  align-items: center;
  cursor: pointer;
  touch-action: none;
}
.track.disabled {
  cursor: default;
  pointer-events: none;
}
.rail {
  position: relative;
  width: 100%;
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.11);
}
.fill {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  border-radius: 999px;
  background: linear-gradient(90deg, #6f95e8, var(--accent));
}
.knob {
  position: absolute;
  top: 50%;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #fff;
  transform: translate(-50%, -50%);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
  opacity: 0;
  transition: opacity 0.15s;
}
.track:hover .knob,
.track:active .knob {
  opacity: 1;
}
.player-right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
}
.rate-chip,
.sleep-chip,
.mini-chip,
.pin-chip {
  height: 28px;
  min-width: 42px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-2);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.rate-chip:hover,
.sleep-chip:hover,
.mini-chip:hover,
.pin-chip:hover {
  color: var(--text);
  border-color: rgba(138, 180, 255, 0.4);
  background: rgba(138, 180, 255, 0.1);
}
.sleep-chip.active,
.mini-chip.active,
.pin-chip.active {
  color: var(--accent-strong);
  border-color: rgba(138, 180, 255, 0.45);
  background: rgba(138, 180, 255, 0.14);
}
.lyric-chip {
  height: 28px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid rgba(138, 180, 255, 0.25);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--accent-strong);
  background: rgba(138, 180, 255, 0.12);
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.lyric-chip:hover {
  background: rgba(138, 180, 255, 0.2);
  border-color: rgba(138, 180, 255, 0.42);
}
.lyric-chip.active {
  background: rgba(138, 180, 255, 0.24);
  border-color: rgba(138, 180, 255, 0.55);
}
.lock-btn.on {
  color: var(--accent);
  background: rgba(138, 180, 255, 0.14);
}
.volume {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-left: 2px;
}
.vrail {
  position: relative;
  width: 62px;
  height: 16px;
  display: flex;
  align-items: center;
  cursor: pointer;
  touch-action: none;
}
.vrail::before {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
}
.vfill {
  position: absolute;
  left: 0;
  height: 4px;
  border-radius: 999px;
  background: rgba(237, 241, 247, 0.85);
  pointer-events: none;
}
.vol-dot {
  position: absolute;
  top: 50%;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #fff;
  transform: translate(-50%, -50%);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);
  opacity: 0;
  transition: opacity 0.15s;
  pointer-events: none;
}
.vrail:hover .vol-dot,
.vrail:active .vol-dot {
  opacity: 1;
}
.v-mid {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 2px;
  height: 8px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.55);
  transform: translate(-50%, -50%);
  pointer-events: none;
}
.vol-val {
  min-width: 34px;
  text-align: right;
  font-size: 10px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
.vol-val.boosted {
  color: #ff9e6e;
}

/* 收藏反馈与播放队列 */
.now {
  position: relative;
}
.fav-btn.on,
.icon-btn.on {
  color: var(--accent-strong);
  background: rgba(138, 180, 255, 0.14);
}
.fav-tip {
  position: absolute;
  left: 0;
  bottom: 46px;
  z-index: 40;
  padding: 7px 11px;
  border-radius: 8px;
  background: rgba(15, 19, 28, 0.96);
  border: 1px solid rgba(138, 180, 255, 0.24);
  color: var(--text);
  font-size: 11px;
  white-space: nowrap;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}
.fav-tip-enter-active,
.fav-tip-leave-active,
.queue-enter-active,
.queue-leave-active {
  transition: opacity 0.15s, transform 0.15s;
}
.fav-tip-enter-from,
.fav-tip-leave-to,
.queue-enter-from,
.queue-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
.queue-pop {
  position: absolute;
  right: 14px;
  bottom: calc(100% + 8px);
  z-index: 35;
  width: min(380px, calc(100vw - 44px));
  max-height: min(420px, 60vh);
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  background: rgba(12, 16, 25, 0.96);
  border: 1px solid rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(24px);
  box-shadow: 0 22px 60px rgba(0, 0, 0, 0.6);
  overflow: hidden;
}
.queue-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}
.queue-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
}
.queue-title em {
  font-style: normal;
  font-size: 10px;
  color: var(--accent-strong);
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(138, 180, 255, 0.14);
  margin-left: 4px;
}
.queue-sub {
  min-width: 0;
  flex: 1;
  font-size: 11px;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.queue-x {
  flex: 0 0 22px;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-3);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
}
.queue-x:hover {
  background: rgba(255, 255, 255, 0.09);
  color: var(--text);
}
.queue-x :deep(svg) {
  width: 11px;
  height: 11px;
}
.queue-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 6px;
}
.qrow {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 9px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  font-size: 11.5px;
  text-align: left;
}
.qrow:hover {
  background: rgba(255, 255, 255, 0.05);
  color: var(--text);
}
.qrow.active {
  background: rgba(138, 180, 255, 0.15);
  color: var(--accent-strong);
}
.qi {
  flex: 0 0 20px;
  font-size: 10px;
  opacity: 0.65;
  font-variant-numeric: tabular-nums;
}
.qn {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.qd {
  flex: 0 0 auto;
  font-size: 10px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.queue-foot {
  flex: 0 0 auto;
  padding: 9px 14px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
  font-size: 10.5px;
  color: var(--text-3);
}
.sleep-pop {
  position: absolute;
  right: 14px;
  bottom: calc(100% + 8px);
  z-index: 35;
  width: 250px;
  border-radius: 14px;
  background: rgba(12, 16, 25, 0.96);
  border: 1px solid rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(24px);
  box-shadow: 0 22px 60px rgba(0, 0, 0, 0.6);
  overflow: hidden;
}
.sleep-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 11px 13px 8px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
}
.sleep-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
  padding: 4px 12px 10px;
}
.sleep-opt {
  height: 32px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-2);
  font-size: 11px;
  cursor: pointer;
}
.sleep-opt:hover,
.sleep-opt.active {
  color: var(--accent-strong);
  border-color: rgba(138, 180, 255, 0.45);
  background: rgba(138, 180, 255, 0.12);
}
.sleep-off {
  width: calc(100% - 24px);
  height: 30px;
  margin: 0 12px 8px;
  border-radius: 8px;
  border: 1px solid rgba(255, 120, 130, 0.25);
  background: rgba(255, 120, 130, 0.07);
  color: #ff9ea2;
  font-size: 11px;
  cursor: pointer;
}
.sleep-foot {
  padding: 8px 13px 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
  font-size: 10.5px;
  color: var(--text-3);
}
</style>
