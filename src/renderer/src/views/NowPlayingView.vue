<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ICONS } from '../icons'
import { showMediaIn, usePlayer } from '../composables/usePlayer'
import { useLyrics } from '../composables/useLyrics'
import { useLyricStyle } from '../composables/useLyricStyle'
import { useSession } from '../composables/useSession'
import { formatTime } from '../utils/format'
import type { LyricLine } from '../utils/lyrics'

const emit = defineEmits<{ (e: 'back'): void }>()

const player = usePlayer()
const ps = player.state
const lyrics = useLyrics()
const { style: lyricStyle } = useLyricStyle()
const { state: session } = useSession()

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex || '')
  if (!m) return `rgba(138,180,255,${alpha})`
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${alpha})`
}
const activeLyricColor = computed(() => lyricStyle.color || '#a9c6ff')
const activeLyricGlow = computed(() => hexToRgba(activeLyricColor.value, 0.28))
const wordGlow = computed(() => hexToRgba(activeLyricColor.value, 0.8))

const scroller = ref<HTMLElement | null>(null)
const posterBroken = ref(false)
const videoHost = ref<HTMLElement | null>(null)

/** 当前是否为需要显示画面的视频轨 */
const isVideo = computed(() => !!ps.current?.isVideo)
/** 非私人模式下视频才可见；私人模式隐藏画面 */
const showVideo = computed(() => isVideo.value && !session.nonPrivate)

/** 把媒体元素在「可见画面容器」和「隐藏宿主」之间移动，不中断播放 */
function syncVideoHost(): void {
  if (showVideo.value && videoHost.value) showMediaIn(videoHost.value)
  else showMediaIn(null)
}

watch([() => ps.current?.key, () => session.nonPrivate], () => {
  void nextTick(syncVideoHost)
})
onMounted(() => {
  void nextTick(syncVideoHost)
})
onBeforeUnmount(() => {
  showMediaIn(null)
})

watch(
  () => ps.work?.id,
  () => {
    posterBroken.value = false
  }
)

const workText = computed(() => {
  if (!ps.work) return ''
  return ps.work.circle ? `${ps.work.circle} · ${ps.work.title}` : ps.work.title
})

const posterSrc = computed(() => ps.work?.mainCover || ps.work?.cover || '')

function scrollToActive(behavior: ScrollBehavior = 'smooth'): void {
  const box = scroller.value
  if (!box) return
  const el = box.querySelector<HTMLElement>('.ly-line.active')
  if (!el) return
  const top = el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2
  box.scrollTo({ top: Math.max(0, top), behavior })
}

watch(
  () => lyrics.activeIndex.value,
  () => {
    void nextTick(() => scrollToActive('smooth'))
  }
)
watch(
  () => lyrics.state.lines,
  () => {
    void nextTick(() => scrollToActive('auto'))
  }
)
onMounted(() => {
  void nextTick(() => scrollToActive('auto'))
})

function seekTo(line: LyricLine): void {
  if (!ps.current) return
  player.seek(Math.max(0, line.time + 0.02 - lyrics.state.offset))
}

const openMediaMsg = ref('')
async function openExternal(): Promise<void> {
  const url = ps.current?.downloadUrl || ps.current?.streamUrl
  if (!url) return
  try {
    const res = await window.api.media.openExternal(url)
    openMediaMsg.value = res.ok ? '' : res.message || '打开失败，请检查系统是否安装了视频播放器'
  } catch {
    openMediaMsg.value = '打开失败，请检查系统是否安装了视频播放器'
  }
}

const downloadBusy = ref(false)
const downloadMsg = ref('')
/** 把当前轨的下载地址提交给 aria2，下载完成后可在「下载」页或本地曲库播放 */
async function downloadCurrent(): Promise<void> {
  const url = ps.current?.downloadUrl
  if (!url || downloadBusy.value) return
  downloadBusy.value = true
  downloadMsg.value = ''
  try {
    const res = await window.api.aria2.add([url])
    downloadMsg.value = res.ok
      ? '已提交下载任务，完成后到「下载」页点击播放，或在「本地曲库」打开'
      : res.message || '提交下载失败'
  } catch {
    downloadMsg.value = '提交下载失败，请检查 aria2 / Motrix 是否已启动'
  } finally {
    downloadBusy.value = false
  }
}

const activeWords = computed(() => {
  const line = lyrics.state.lines[lyrics.activeIndex.value]
  if (!line?.words?.length) return []
  const t = lyrics.effectiveTime.value
  return line.words.map((w) => ({
    text: w.text,
    active: t >= w.time && t < w.end,
    passed: t >= w.end
  }))
})

const hasWordTiming = computed(() => !!lyrics.state.lines[lyrics.activeIndex.value]?.words?.length)
</script>

<template>
  <div class="nowplaying">
    <div class="topbar">
      <button type="button" class="back" @click="emit('back')">
        <span class="back-ico" v-html="ICONS.arrowRight"></span>
        返回
      </button>
      <span class="crumb">正在播放</span>
    </div>

    <div class="np-body">
      <aside class="np-left">
        <div class="poster" :class="{ masked: session.nonPrivate }">
          <template v-if="session.nonPrivate">
            <div class="masked-tile">
              <span v-html="ICONS.eyeOff"></span>
              <em>画面已隐藏</em>
            </div>
          </template>
          <template v-else-if="showVideo">
            <div ref="videoHost" class="video-host"></div>
            <span class="video-badge">视频</span>
          </template>
          <template v-else-if="ps.work && posterSrc && !posterBroken">
            <img :src="posterSrc" alt="" referrerpolicy="no-referrer" @error="posterBroken = true" />
          </template>
          <div v-else class="poster-fallback">
            <span v-html="ICONS.music"></span>
          </div>
        </div>

        <div class="track-title" :class="{ masked: session.nonPrivate }">
          {{ session.nonPrivate ? '名称已隐藏' : ps.current?.title || '还没有正在播放的作品' }}
        </div>
        <div v-if="session.nonPrivate" class="work-line">非私人模式</div>
        <div v-else-if="workText" class="work-line">{{ workText }}</div>

        <div class="status-line">
          <template v-if="ps.error">
            <span class="error">{{ ps.error }}</span>
          </template>
          <template v-else-if="ps.current">
            <span>{{ ps.playing ? '正在播放' : '已暂停' }}</span>
            <span class="sep">·</span>
            <span>{{ formatTime(ps.currentTime) }} / {{ formatTime(ps.duration || ps.current.duration || 0) }}</span>
            <template v-if="ps.loading">
              <span class="sep">·</span>
              <span>缓冲中…</span>
            </template>
          </template>
          <template v-else>从「全部」挑一个作品开始</template>
        </div>
        <div v-if="isVideo && !session.nonPrivate" class="video-actions">
          <button
            v-if="ps.needsDownload"
            type="button"
            class="btn-download"
            :disabled="downloadBusy"
            @click="downloadCurrent"
          >
            <span class="ext-ico">↓</span>
            {{ downloadBusy ? '提交中…' : '下载此视频' }}
          </button>
          <button type="button" class="btn-external" @click="openExternal">
            <span class="ext-ico">↗</span>
            用外部播放器打开
          </button>
          <span v-if="downloadMsg" class="ext-msg ok">{{ downloadMsg }}</span>
          <span v-else-if="openMediaMsg" class="ext-msg">{{ openMediaMsg }}</span>
        </div>
      </aside>

      <section class="lyrics-panel">
        <header class="ly-head">
          <span class="ly-title">歌词</span>
          <span v-if="!session.nonPrivate && lyrics.state.lines.length" class="ly-meta">
            {{ lyrics.state.lines.length }} 行
            <template v-if="lyrics.state.source"> · {{ lyrics.state.source }}</template>
            <template v-if="hasWordTiming"> · 逐字歌词</template>
            · 点击歌词可跳转
          </span>
          <div class="offset-controls">
            <button type="button" title="歌词提前 0.5 秒" @click="lyrics.adjustOffset(-0.5)">−0.5s</button>
            <span :title="lyrics.state.offset === 0 ? '歌词时间轴正常' : '当前歌词偏移'">
              {{ lyrics.state.offset > 0 ? '+' : '' }}{{ lyrics.state.offset.toFixed(1) }}s
            </span>
            <button type="button" title="歌词延后 0.5 秒" @click="lyrics.adjustOffset(0.5)">+0.5s</button>
            <button
              v-if="lyrics.state.offset !== 0"
              type="button"
              class="offset-reset"
              title="重置偏移"
              @click="lyrics.resetOffset()"
            >
              重置
            </button>
          </div>
        </header>
        <div ref="scroller" class="ly-scroll">
          <div v-if="session.nonPrivate" class="ly-empty">
            非私人模式已开启
            <span>歌词已隐藏</span>
          </div>
          <div v-else-if="!ps.current" class="ly-empty">还没有正在播放的作品</div>
          <div v-else-if="lyrics.state.loading" class="ly-empty">歌词加载中…</div>
          <div v-else-if="lyrics.state.lines.length === 0" class="ly-empty">
            {{ lyrics.state.error || '暂无歌词' }}
          </div>
          <template v-else>
            <div class="ly-pad"></div>
            <button
              v-for="(line, i) in lyrics.state.lines"
              :key="i"
              type="button"
              class="ly-line"
              :class="{
                active: i === lyrics.activeIndex.value,
                passed: i < lyrics.activeIndex.value
              }"
              :style="
                i === lyrics.activeIndex.value
                  ? { color: activeLyricColor, textShadow: `0 2px 16px ${activeLyricGlow}` }
                  : {}
              "
              @click="seekTo(line)"
            >
              <span v-if="i === lyrics.activeIndex.value && line.words?.length" class="word-line">
                <span
                  v-for="(word, wi) in activeWords"
                  :key="wi"
                  :class="{ active: word.active, passed: word.passed }"
                  :style="word.active ? { color: '#fff', textShadow: `0 0 14px ${wordGlow}` } : {}"
                >{{ word.text }}</span>
              </span>
              <span v-else>{{ line.text }}</span>
            </button>
            <div class="ly-pad"></div>
          </template>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.nowplaying {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.topbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 28px 6px;
}
.back {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px 0 9px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-2);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s;
}
.back:hover {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.07);
}
.back-ico {
  display: inline-flex;
  transform: rotate(180deg);
}
.crumb {
  font-size: 11.5px;
  color: var(--text-3);
}

.np-body {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 300px 1fr;
  gap: 26px;
  padding: 10px 28px 14px;
}
.np-left {
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding-top: 8px;
}
.poster {
  position: relative;
  width: min(260px, 100%);
  aspect-ratio: 1 / 1;
  border-radius: var(--radius-lg);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: linear-gradient(150deg, #1d2a44, #0c1220);
  box-shadow: 0 22px 50px rgba(0, 0, 0, 0.5);
}
.poster img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.video-host {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  background: #000;
}
.video-host :deep(video) {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
  background: #000;
}
.video-badge {
  position: absolute;
  top: 9px;
  left: 9px;
  z-index: 3;
  padding: 3px 8px;
  border-radius: 999px;
  background: rgba(255, 122, 69, 0.85);
  color: #fff;
  font-size: 10px;
  line-height: 1.3;
}
.poster-fallback {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--text-3);
}
.poster-fallback :deep(svg) {
  width: 46px;
  height: 46px;
}
.poster.masked {
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.05), rgba(255, 255, 255, 0.02));
  border-style: dashed;
  border-color: rgba(255, 255, 255, 0.13);
  box-shadow: none;
}
.masked-tile {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  color: var(--text-3);
}
.masked-tile em {
  font-style: normal;
  font-size: 11.5px;
  letter-spacing: 0.4px;
}
.masked-tile :deep(svg) {
  width: 28px;
  height: 28px;
  opacity: 0.8;
}
.track-title {
  margin-top: 18px;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.5;
  color: var(--text);
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.track-title.masked {
  color: var(--text-2);
  letter-spacing: 1px;
  font-weight: 400;
}
.work-line {
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.6;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.status-line {
  margin-top: 12px;
  font-size: 11.5px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.status-line .sep {
  margin: 0 5px;
  opacity: 0.5;
}
.status-line .error {
  color: #ff9ea2;
}
.video-actions {
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}
.btn-external,
.btn-download {
  height: 32px;
  padding: 0 12px;
  border-radius: 9px;
  font-size: 11.5px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: all 0.15s;
}
.btn-external {
  border: 1px solid rgba(255, 122, 69, 0.4);
  background: rgba(255, 122, 69, 0.1);
  color: #ff9e6e;
}
.btn-external:hover {
  background: rgba(255, 122, 69, 0.2);
  border-color: rgba(255, 122, 69, 0.6);
}
.btn-download {
  border: 1px solid rgba(138, 180, 255, 0.4);
  background: rgba(138, 180, 255, 0.12);
  color: var(--accent-strong);
}
.btn-download:hover:not(:disabled) {
  background: rgba(138, 180, 255, 0.22);
  border-color: rgba(138, 180, 255, 0.6);
}
.btn-download:disabled {
  opacity: 0.55;
  cursor: default;
}
.ext-ico {
  font-size: 13px;
}
.ext-msg {
  font-size: 10.5px;
  color: #ff9ea2;
  line-height: 1.5;
}
.ext-msg.ok {
  color: var(--ok);
}

.lyrics-panel {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-radius: var(--radius-lg);
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.035);
  backdrop-filter: blur(22px);
  box-shadow: 0 18px 44px rgba(0, 0, 0, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.04);
  overflow: hidden;
}
.ly-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 22px 8px;
}
.ly-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
}
.ly-meta {
  flex: 1;
  min-width: 0;
  font-size: 11px;
  color: var(--text-3);
}
.offset-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
}
.offset-controls button {
  height: 24px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-2);
  font-size: 10.5px;
  cursor: pointer;
}
.offset-controls button:hover {
  color: var(--accent-strong);
  border-color: rgba(138, 180, 255, 0.4);
}
.offset-controls .offset-reset {
  color: #ff9ea2;
}
.offset-controls span {
  min-width: 42px;
  text-align: center;
  font-size: 10.5px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.ly-scroll {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 26px;
  scrollbar-width: none;
}
.ly-scroll::-webkit-scrollbar {
  width: 0;
}
.ly-pad {
  height: 38%;
  min-height: 90px;
}
.ly-line {
  display: block;
  width: 100%;
  border: 0;
  background: transparent;
  padding: 9px 0;
  text-align: center;
  font-family: inherit;
  font-size: 14px;
  line-height: 1.65;
  color: var(--text-3);
  cursor: pointer;
  transition: color 0.2s, font-size 0.2s, opacity 0.2s;
  overflow-wrap: anywhere;
}
.ly-line:hover {
  color: var(--text-2);
}
.ly-line.passed {
  color: var(--text-3);
  opacity: 0.55;
}
.ly-line.active {
  color: var(--accent-strong);
  font-size: 17px;
  font-weight: 600;
  letter-spacing: 0.3px;
  opacity: 1;
  text-shadow: 0 2px 16px rgba(138, 180, 255, 0.28);
}
.word-line {
  display: inline;
}
.word-line span {
  color: var(--text-3);
  transition: color 0.12s, opacity 0.12s;
}
.word-line span.passed {
  color: var(--text-2);
  opacity: 0.75;
}
.word-line span.active {
  color: #fff;
  text-shadow: 0 0 14px rgba(138, 180, 255, 0.8);
}
.ly-empty {
  height: 100%;
  min-height: 220px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  text-align: center;
  font-size: 13px;
  color: var(--text-2);
  line-height: 1.8;
}
.ly-empty span {
  font-size: 11.5px;
  color: var(--text-3);
}
</style>
