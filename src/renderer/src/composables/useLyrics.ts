import { computed, reactive, watch, watchEffect } from 'vue'
import type { TrackItem } from '../../../shared/types'
import { findActiveLine, parseSubtitle } from '../utils/lyrics'
import type { LyricLine } from '../utils/lyrics'
import { usePlayer } from './usePlayer'
import { useSession } from './useSession'

const player = usePlayer()
const ps = player.state
const { state: session } = useSession()

const OFFSET_KEY = 'lyricOffsets'

const state = reactive({
  lines: [] as LyricLine[],
  loading: false,
  error: '',
  format: '',
  source: '',
  offset: 0
})

let loadSeq = 0

function offsetKey(): string {
  return ps.work?.id || ps.current?.key || ''
}

function readOffset(): number {
  try {
    const map = window.api.ui.getState<Record<string, number>>(OFFSET_KEY) ?? {}
    const v = map[offsetKey()]
    return typeof v === 'number' && Number.isFinite(v) ? v : 0
  } catch {
    return 0
  }
}

function saveOffset(v: number): void {
  const key = offsetKey()
  if (!key) return
  try {
    const map = window.api.ui.getState<Record<string, number>>(OFFSET_KEY) ?? {}
    const next = Math.round(v * 10) / 10
    if (next === 0) delete map[key]
    else map[key] = next
    window.api.ui.setState(OFFSET_KEY, next === 0 && Object.keys(map).length === 0 ? null : map)
    state.offset = next
  } catch {
    // 忽略
  }
}

function setOffset(v: number): void {
  saveOffset(Math.max(-30, Math.min(30, v)))
}

function adjustOffset(delta: number): void {
  setOffset(state.offset + delta)
}

function resetOffset(): void {
  saveOffset(0)
}

watch(offsetKey, () => {
  state.offset = readOffset()
}, { immediate: true })

async function loadFor(track: TrackItem | null): Promise<void> {
  const seq = ++loadSeq
  state.lines = []
  state.error = ''
  state.format = ''
  state.source = ''
  if (!track) {
    state.loading = false
    return
  }
  state.loading = true
  try {
    // 1) 优先尝试本地字幕（按作品 RJ 号 + 音轨序号匹配）
    const workRj = ps.work?.rj || ''
    if (workRj) {
      const local = await window.api.subtitles.local(workRj, ps.index)
      if (seq !== loadSeq) return
      if (local.ok && local.data?.content) {
        const parsed = parseSubtitle(local.data.content)
        if (seq !== loadSeq) return
        if (parsed.lines.length > 0) {
          state.lines = parsed.lines
          state.format = parsed.format
          state.source = '本地字幕'
          state.loading = false
          return
        }
      }
    }
    // 2) 在线字幕
    if (!track.subtitleUrl) {
      state.error = '暂无歌词'
      state.loading = false
      return
    }
    const res = await window.api.subtitles.get(track.subtitleUrl)
    if (seq !== loadSeq) return
    if (res.ok && res.data) {
      const parsed = parseSubtitle(res.data.content)
      if (seq !== loadSeq) return
      state.lines = parsed.lines
      state.format = parsed.format
      state.source = '在线字幕'
      if (parsed.lines.length === 0) state.error = '歌词内容为空'
    } else {
      state.error = res.message || '歌词加载失败'
    }
  } catch (e) {
    if (seq === loadSeq) state.error = e instanceof Error ? e.message : String(e)
  } finally {
    if (seq === loadSeq) state.loading = false
  }
}

// 监听音轨对象而非仅 key：重启恢复的占位音轨与真实音轨 key 相同，
// 但如果只监听 key，点击播放拉取到真实字幕地址后不会重新加载字幕。
watch(
  () => ps.current,
  (track) => {
    // 启动恢复的占位音轨没有字幕地址，等点击播放拿到真实音轨再加载
    if (ps.restored && !track?.subtitleUrl) {
      state.lines = []
      state.error = ''
      state.format = ''
      state.source = ''
      state.loading = false
      return
    }
    void loadFor(track)
  },
  { immediate: true }
)

const effectiveTime = computed(() => ps.currentTime + state.offset)
const activeIndex = computed(() => findActiveLine(state.lines, effectiveTime.value))

const currentText = computed(() => {
  if (session.nonPrivate) return '歌词已隐藏'
  if (!ps.current) return ''
  if (state.loading) return ''
  if (activeIndex.value >= 0) return state.lines[activeIndex.value]?.text ?? ''
  return ''
})

const nextText = computed(() => {
  if (session.nonPrivate) return '非私人模式已开启'
  if (!ps.current || state.loading || state.lines.length === 0) return ''
  if (activeIndex.value < 0) return state.lines[0]?.text ?? ''
  return state.lines[activeIndex.value + 1]?.text ?? ''
})

function buildPayload(): { current: string; next: string; hint: string; playing: boolean } {
  const playing = !!ps.playing
  if (session.nonPrivate) {
    return { current: '歌词已隐藏', next: '非私人模式已开启', hint: '', playing }
  }
  if (!ps.current) return { current: '', next: '', hint: '还没有正在播放的作品', playing }
  if (ps.restored) return { current: '', next: '', hint: '点击播放后加载歌词', playing }
  if (state.loading) return { current: '', next: '', hint: '歌词加载中…', playing }
  if (state.lines.length === 0) {
    return { current: '', next: '', hint: state.error || '暂无歌词', playing }
  }
  const idx = activeIndex.value
  const cur = idx >= 0 ? state.lines[idx]?.text ?? '' : ''
  const nxt = idx + 1 < state.lines.length ? state.lines[idx + 1]?.text ?? '' : ''
  return { current: cur, next: nxt, hint: '', playing }
}

let lastPushed = ''
watchEffect(() => {
  const payload = buildPayload()
  const key = JSON.stringify(payload)
  if (key === lastPushed) return
  lastPushed = key
  try {
    void window.api.lyric.push(payload)
  } catch {
    // 忽略推送失败
  }
})

export function useLyrics() {
  return {
    state,
    activeIndex,
    effectiveTime,
    currentText,
    nextText,
    setOffset,
    adjustOffset,
    resetOffset
  }
}
