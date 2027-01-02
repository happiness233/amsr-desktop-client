import { reactive, watch } from 'vue'
import type { TrackGroup, TrackItem, WorkItem } from '../../../shared/types'

export type RepeatMode = 'off' | 'all' | 'one'

interface PlayerState {
  work: WorkItem | null
  group: TrackGroup | null
  queue: TrackItem[]
  index: number
  current: TrackItem | null
  playing: boolean
  loading: boolean
  currentTime: number
  duration: number
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: RepeatMode
  error: string
  usingLow: boolean
  /** 播放倍速 */
  rate: number
  /** 睡眠定时结束时间戳（毫秒），null 表示未开启 */
  sleepUntil: number | null
  /** 睡眠定时剩余秒数 */
  sleepRemaining: number
  /** 是否处于睡眠定时最后渐弱阶段 */
  sleepFading: boolean
  /** 本次播放从多少秒开始续播 */
  resumedFrom: number
  /** 视频轨内嵌播放失败（编码不受支持等），可改用外部播放器 */
  videoFailed: boolean
  /** 当前轨只有下载地址、没有在线流，必须先下载 */
  needsDownload: boolean
  /** 长时间卡在加载中（看门狗触发），用于弹窗提醒检查代理 */
  stuck: boolean
  /** 启动时从上次播放会话恢复（尚未真正加载媒体，首次点播放时才拉取音轨并续播） */
  restored: boolean
}

interface PlayerPrefs {
  volume: number
  rate: number
}

interface ProgressEntry {
  position: number
  updatedAt: number
}

type ProgressMap = Record<string, ProgressEntry>

const PREFS_KEY = 'playerPrefs'
const PROGRESS_KEY = 'playbackProgress'
const SESSION_KEY = 'lastSession'
const STATS_KEY = 'playStats'
const RATE_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2]
/** 音量可放大到 200%（超过推荐音量 100%） */
const MAX_VOLUME = 2

export interface PlayStatEntry {
  count: number
  lastAt: number
  work: WorkItem
  months: Record<string, number>
}

type PlayStatsMap = Record<string, PlayStatEntry>

function loadPrefs(): PlayerPrefs {
  try {
    const raw = window.api.ui.getState<PlayerPrefs>(PREFS_KEY)
    if (raw && typeof raw === 'object') {
      return {
        volume:
          typeof raw.volume === 'number' && raw.volume >= 0 && raw.volume <= MAX_VOLUME
            ? raw.volume
            : 0.8,
        rate: RATE_OPTIONS.includes(raw.rate) ? raw.rate : 1
      }
    }
  } catch {
    // 忽略
  }
  return { volume: 0.8, rate: 1 }
}

function savePrefs(): void {
  try {
    window.api.ui.setState(PREFS_KEY, { volume: state.volume, rate: state.rate })
  } catch {
    // 忽略
  }
}

function loadProgressMap(): ProgressMap {
  try {
    const raw = window.api.ui.getState<ProgressMap>(PROGRESS_KEY)
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  } catch {
    return {}
  }
}

function saveProgressMap(map: ProgressMap): void {
  try {
    window.api.ui.setState(PROGRESS_KEY, map)
  } catch {
    // 忽略
  }
}

/** 上次播放会话：作品 + 音轨分组 + 音轨 + 队列下标 + 秒数，程序重启后可继续播放 */
interface SavedSession {
  work: WorkItem
  groupKey: string
  groupLabel: string
  trackKey: string
  trackTitle: string
  trackIndex: number
  position: number
  duration: number
  updatedAt: number
}

function loadSession(): SavedSession | null {
  try {
    const raw = window.api.ui.getState<Partial<SavedSession>>(SESSION_KEY)
    if (!raw || typeof raw !== 'object') return null
    if (!raw.work || typeof raw.work !== 'object' || !(raw.work as WorkItem).id) return null
    if (typeof raw.trackKey !== 'string' || !raw.trackKey) return null
    return {
      work: raw.work as WorkItem,
      groupKey: typeof raw.groupKey === 'string' ? raw.groupKey : '',
      groupLabel: typeof raw.groupLabel === 'string' ? raw.groupLabel : '',
      trackKey: raw.trackKey,
      trackTitle: typeof raw.trackTitle === 'string' ? raw.trackTitle : '',
      trackIndex: Number(raw.trackIndex) || 0,
      position: Math.max(0, Number(raw.position) || 0),
      duration: Math.max(0, Number(raw.duration) || 0),
      updatedAt: Number(raw.updatedAt) || 0
    }
  } catch {
    return null
  }
}

const savedSession: { current: SavedSession | null } = { current: loadSession() }

function writeSession(): void {
  try {
    window.api.ui.setState(SESSION_KEY, savedSession.current)
  } catch {
    // 忽略
  }
}

/** 把当前播放状态写入会话记录（切歌时 position 传续播点，进度更新时传当前秒数） */
function saveSessionFromState(position: number): void {
  const w = state.work
  const t = state.current
  if (!w?.id || !t?.key) return
  try {
    const plainWork = JSON.parse(JSON.stringify(w)) as WorkItem
    const prev = savedSession.current
    savedSession.current = {
      work: plainWork,
      groupKey: state.group?.key || prev?.groupKey || '',
      groupLabel: state.group?.label || prev?.groupLabel || '',
      trackKey: t.key,
      trackTitle: t.title || prev?.trackTitle || '',
      trackIndex: state.index >= 0 ? state.index : (prev?.trackIndex ?? 0),
      position: Math.max(0, Math.floor(position)),
      duration: Math.max(0, state.duration || t.duration || 0),
      updatedAt: Date.now()
    }
    writeSession()
  } catch {
    // 忽略
  }
}

function notePlayStat(work: WorkItem): void {
  try {
    const id = work?.id
    if (!id) return
    const plain = JSON.parse(JSON.stringify(work)) as WorkItem
    const map = (window.api.ui.getState<PlayStatsMap>(STATS_KEY) ?? {}) as PlayStatsMap
    const now = Date.now()
    const month = new Date(now).toISOString().slice(0, 7)
    const prev = map[id] ?? { count: 0, lastAt: 0, work: plain, months: {} }
    prev.count += 1
    prev.lastAt = now
    prev.work = plain
    prev.months = { ...(prev.months ?? {}), [month]: (prev.months?.[month] ?? 0) + 1 }
    map[id] = prev
    window.api.ui.setState(STATS_KEY, map)
    window.dispatchEvent(new Event('happiear:stats-changed'))
  } catch {
    // 忽略
  }
}

export function getPlayStats(): PlayStatsMap {
  try {
    return (window.api.ui.getState<PlayStatsMap>(STATS_KEY) ?? {}) as PlayStatsMap
  } catch {
    return {}
  }
}

export function clearPlayStats(): void {
  try {
    window.api.ui.setState(STATS_KEY, null)
  } catch {
    // 忽略
  }
}

const initialPrefs = loadPrefs()

const state = reactive<PlayerState>({
  work: null,
  group: null,
  queue: [],
  index: -1,
  current: null,
  playing: false,
  loading: false,
  currentTime: 0,
  duration: 0,
  volume: initialPrefs.volume,
  muted: false,
  shuffle: false,
  repeat: 'all',
  error: '',
  usingLow: false,
  rate: initialPrefs.rate,
  sleepUntil: null,
  sleepRemaining: 0,
  sleepFading: false,
  resumedFrom: 0,
  videoFailed: false,
  needsDownload: false,
  stuck: false,
  restored: false
})

// 加载态统一看门狗：任何来源把 loading 置 true 都开始计时，false 则清除。
// 进度长时间不动时置 stuck，由 UI 弹窗提醒检查代理。
watch(
  () => state.loading,
  (loading) => {
    if (loading) armStuckWatch()
    else clearStuckWatch()
  }
)

// 启动时恢复上次播放会话（只恢复界面状态，不自动播放；首次点播放时再拉取最新音轨地址续播）
;(function restoreSessionState() {
  const s = savedSession.current
  if (!s) return
  const miniTrack: TrackItem = {
    key: s.trackKey,
    title: s.trackTitle || '上次播放的音轨',
    duration: s.duration || 0,
    streamUrl: '',
    lowUrl: '',
    downloadUrl: '',
    subtitleUrl: '',
    isVideo: false,
    needsDownload: false
  }
  state.work = s.work
  state.group = { key: s.groupKey, label: s.groupLabel, tracks: [miniTrack] }
  state.queue = []
  state.index = -1
  state.current = miniTrack
  state.currentTime = Math.max(0, s.position || 0)
  state.duration = Math.max(0, s.duration || 0)
  state.playing = false
  state.loading = false
  state.restored = true
})()

// 用 video 元素承载所有媒体：它能播纯音频，也能在需要时显示视频画面。
// 不挂到 DOM 时只输出声音；播放页会把它挂上以显示画面。
let audio: HTMLVideoElement | null = null
let pendingResume = 0
let lastPersistAt = 0
/** 上一次 timeupdate 观测到的进度，用于兜底判断媒体是否真在推进 */
let lastObservedTime = 0
/** 加载卡住看门狗：loading 持续且进度不动超过阈值时触发提醒 */
let stuckTimer: ReturnType<typeof setInterval> | null = null
/** waiting 超时自动恢复：卡在缓冲时切换线路 / 刷新地址重试，避免一直干等 */
let waitingRetryTimer: ReturnType<typeof setTimeout> | null = null
/** 当前播放 / 重载请求的代次：快速切歌或重试后，旧请求自动失效 */
let mediaGen = 0
/** 本次播放已自动恢复的次数（换线路 / 换新地址），达到上限后交给弹窗 */
let recoverAttempts = 0
/** 正在恢复媒体（断开旧连接、探测线路、重载）期间忽略旧请求的 error 事件 */
let recovering = false
const WAITING_RETRY_MS = 5_000
const MAX_AUTO_RECOVER = 2
const STUCK_MS = 15_000

function clearWaitingRetry(): void {
  if (waitingRetryTimer) {
    clearTimeout(waitingRetryTimer)
    waitingRetryTimer = null
  }
}

function mediaSourceOf(track: TrackItem): string {
  if (state.usingLow && track.lowUrl) return track.lowUrl
  return track.streamUrl || track.lowUrl
}

/** 网络音频在加载前先探测线路：优先直连，直连不通自动走代理 */
async function prepareMediaSource(src: string, force = false): Promise<void> {
  if (!/^https?:\/\//i.test(src)) return
  try {
    await window.api.media.prepare(src, force)
  } catch {
    // 探测失败不阻塞播放，播放失败后由恢复流程处理
  }
}

function loadIntoElement(
  el: HTMLVideoElement,
  src: string,
  gen: number,
  autoplay: boolean
): void {
  if (gen !== mediaGen) return
  el.src = src
  el.playbackRate = state.rate
  el.load()
  if (autoplay) {
    void el.play().catch((e: unknown) => {
      if (gen !== mediaGen) return
      onPlayRejected(e)
    })
  } else {
    state.loading = false
  }
}

/** waiting 一段时间仍无数据时触发自动恢复，每个播放周期最多两次 */
function scheduleWaitingRecover(): void {
  if (waitingRetryTimer || recovering || !state.current) return
  if (recoverAttempts >= MAX_AUTO_RECOVER) return
  waitingRetryTimer = setTimeout(() => {
    waitingRetryTimer = null
    if (recovering || !state.loading || !state.current) return
    if (recoverAttempts >= MAX_AUTO_RECOVER) return
    const freshUrl = recoverAttempts >= 1
    recoverAttempts += 1
    void recoverPlayback(freshUrl, false)
  }, WAITING_RETRY_MS)
}

/**
 * 媒体播放失败 / 长时间无进度时恢复：
 * - 清掉卡住的旧连接与缓存；
 * - 标记刚刚失败的线路，自动切换到另一条线路（直连 / 代理互切）重新探测；
 * - 第二次恢复还会重新拉取音轨列表换一条新的流地址（处理签名地址过期）；
 * - hardReset 用于用户手动「重试播放」，同时清空失败线路记录并强制重新探测。
 */
async function recoverPlayback(freshUrl: boolean, hardReset: boolean): Promise<void> {
  if (recovering || !state.current) return
  recovering = true
  const gen = ++mediaGen
  const el = ensureAudio()
  const resumeAt =
    el.currentTime > 1 ? el.currentTime : Math.max(state.resumedFrom || 0, state.currentTime || 0)
  state.loading = true
  state.error = ''
  try {
    if (hardReset) {
      try {
        await window.api.media.reset()
      } catch {
        // 忽略重置失败
      }
      if (gen !== mediaGen) return
    }
    if (freshUrl && state.work?.id) {
      const curKey = state.current.key
      try {
        const res = await window.api.tracks.list(state.work.id)
        if (gen !== mediaGen) return
        if (res.ok && res.data) {
          let group = state.group
            ? res.data.groups.find((g) => g.key === state.group?.key)
            : undefined
          let idx = group ? group.tracks.findIndex((t) => t.key === curKey) : -1
          if (!group || idx < 0) {
            for (const g of res.data.groups) {
              const i = g.tracks.findIndex((t) => t.key === curKey)
              if (i >= 0) {
                group = g
                idx = i
                break
              }
            }
          }
          if (group && idx >= 0) {
            state.group = group
            state.queue = group.tracks
            state.index = idx
            state.current = group.tracks[idx]
            state.needsDownload = !!group.tracks[idx].needsDownload
          }
        }
      } catch {
        // 刷新地址失败仍用原地址重试
      }
      if (gen !== mediaGen) return
    }
    const track = state.current
    if (!track) return
    const src = mediaSourceOf(track)
    if (!src) return
    if (/^https?:\/\//i.test(src)) {
      try {
        if (hardReset) await window.api.media.prepare(src, true)
        else await window.api.media.recover(src)
      } catch {
        // 线路探测失败仍用当前设置尝试
      }
      if (gen !== mediaGen) return
    }
    pendingResume = resumeAt > 1 ? resumeAt : 0
    state.currentTime = pendingResume
    lastObservedTime = pendingResume
    loadIntoElement(el, src, gen, true)
  } catch {
    // 恢复失败由看门狗与弹窗兜底
  } finally {
    if (gen === mediaGen) recovering = false
  }
}

function clearStuckWatch(): void {
  if (stuckTimer) {
    clearInterval(stuckTimer)
    stuckTimer = null
  }
}
function armStuckWatch(): void {
  clearStuckWatch()
  state.stuck = false
  stuckArmedAt = Date.now()
  stuckTimer = setInterval(() => {
    // 已不在加载，或进度已推进（lastObservedTime 变化）→ 取消
    if (!state.loading || state.currentTime > lastObservedTime + 0.05) {
      clearStuckWatch()
      return
    }
    if (Date.now() - stuckArmedAt >= STUCK_MS) {
      state.stuck = true
      clearStuckWatch()
    }
  }, 2000)
}
let stuckArmedAt = 0
let fadeTimer: ReturnType<typeof setInterval> | null = null
let sleepTimer: ReturnType<typeof setInterval> | null = null

// Web Audio 增益：原生 audio.volume 上限为 1.0，超过 100% 用 GainNode 放大，
// 再串一级 DynamicsCompressorNode 压住峰值，避免放大后削波失真。
// 只在首次把音量调到 >1 时懒建立音频图，避免影响正常的原生播放路径。
let audioCtx: AudioContext | null = null
let gainNode: GainNode | null = null
let compressorNode: DynamicsCompressorNode | null = null
let sourceNode: MediaElementAudioSourceNode | null = null

/** 把界面音量（0~2）映射成实际增益：100% 以内线性，超过 100% 加快放大（200% = 8 倍 / +18dB） */
function volumeToGain(v: number): number {
  return v <= 1 ? v : 1 + (v - 1) * 7
}

/** 懒建立音频增益图；失败时返回 false，音量将回退到原生上限 1.0 */
function ensureGainGraph(el: HTMLVideoElement): boolean {
  if (gainNode) return true
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return false
    const ctx = new Ctx()
    const source = ctx.createMediaElementSource(el)
    const gain = ctx.createGain()
    const compressor = ctx.createDynamicsCompressor()
    // 只在超过 100% 时介入压限；高比值硬限幅压住 8 倍增益下的峰值，响度更高且不易破音
    compressor.threshold.value = 0
    compressor.knee.value = 12
    compressor.ratio.value = 20
    compressor.attack.value = 0.003
    compressor.release.value = 0.25
    gain.gain.value = state.muted ? 0 : volumeToGain(effectiveVolume())
    source.connect(gain)
    gain.connect(compressor)
    compressor.connect(ctx.destination)
    audioCtx = ctx
    sourceNode = source
    gainNode = gain
    compressorNode = compressor
    if (ctx.state === 'suspended') void ctx.resume()
    return true
  } catch {
    audioCtx = null
    sourceNode = null
    gainNode = null
    compressorNode = null
    return false
  }
}

/** 当前可用于增益的音量值（考虑静音与淡出） */
function effectiveVolume(): number {
  if (state.muted) return 0
  return Math.min(MAX_VOLUME, Math.max(0, state.volume))
}

/** 最近一次写入的界面音量（0~2），供淡入淡出取起点，避免与增益倍率混淆 */
let lastWriteVolume = Math.min(MAX_VOLUME, Math.max(0, state.volume))

/** 统一把音量写入增益节点或原生元素；内部值可为 0~2 */
function writeVolume(value: number, el: HTMLVideoElement): void {
  const v = Math.min(MAX_VOLUME, Math.max(0, value))
  lastWriteVolume = v
  if (gainNode && audioCtx) {
    const now = audioCtx.currentTime
    // 用 setTargetAtTime 平滑过渡，避免突然跳变产生「啪」的爆音
    gainNode.gain.setTargetAtTime(volumeToGain(v), now, 0.015)
    if (compressorNode) {
      compressorNode.threshold.setTargetAtTime(v > 1 ? -6 : 0, now, 0.02)
    }
    // 走增益图时原生音量保持满格，避免二次衰减
    el.volume = 1
  } else {
    el.volume = Math.min(1, v)
  }
}

function progressKey(): string {
  const w = state.work?.id || ''
  const t = state.current?.key || ''
  return w && t ? `${w}::${t}` : ''
}

function noteProgress(position: number, force = false): void {
  const key = progressKey()
  if (!key) return
  const now = Date.now()
  if (!force && now - lastPersistAt < 5000) return
  lastPersistAt = now
  const map = loadProgressMap()
  map[key] = { position: Math.max(0, Math.floor(position)), updatedAt: now }
  saveProgressMap(map)
  // 同步更新上次播放会话的位置，重启后可直接从该音轨的该秒数继续
  const sess = savedSession.current
  if (sess && sess.work.id === state.work?.id && sess.trackKey === state.current?.key) {
    sess.position = Math.max(0, Math.floor(position))
    if (state.duration > 0) sess.duration = state.duration
    sess.updatedAt = now
    writeSession()
  }
}

function stopFade(): void {
  if (fadeTimer) {
    clearInterval(fadeTimer)
    fadeTimer = null
  }
}

/** 在指定时长内把音量渐变到 target，不修改 state.volume（用户设定值） */
function fadeTo(target: number, durationMs: number, onDone?: () => void): void {
  stopFade()
  const el = audio
  if (!el) {
    onDone?.()
    return
  }
  const to = Math.min(MAX_VOLUME, Math.max(0, target))
  if (durationMs <= 0) {
    writeVolume(to, el)
    onDone?.()
    return
  }
  const from = lastWriteVolume
  const start = Date.now()
  fadeTimer = setInterval(() => {
    const ratio = Math.min(1, (Date.now() - start) / durationMs)
    writeVolume(from + (to - from) * ratio, el)
    if (ratio >= 1) {
      stopFade()
      onDone?.()
    }
  }, 50)
}

function ensureAudio(): HTMLVideoElement {
  if (audio) return audio
  const el = document.createElement('video')
  el.preload = 'auto'
  el.playsInline = true
  el.volume = Math.min(1, state.volume)
  el.playbackRate = state.rate

  el.addEventListener('timeupdate', () => {
    state.currentTime = el.currentTime
    // 兜底：waiting 后恢复播放时浏览器不一定再触发 playing/canplay，
    // 导致 loading 卡在 true。只要进度确实在前进，就说明在正常播放，清掉加载态。
    // 用「比上次更大」判断，避免 seek 后退或重复同一时刻误清。
    if (el.currentTime > lastObservedTime + 0.05) {
      state.loading = false
      clearStuckWatch()
    }
    lastObservedTime = el.currentTime
    noteProgress(el.currentTime)
  })
  el.addEventListener('durationchange', () => {
    if (Number.isFinite(el.duration) && el.duration > 0) state.duration = el.duration
  })
  el.addEventListener('loadedmetadata', () => {
    state.duration =
      Number.isFinite(el.duration) && el.duration > 0
        ? el.duration
        : state.current?.duration || 0
    el.playbackRate = state.rate
    if (pendingResume > 0 && Number.isFinite(el.duration) && pendingResume < el.duration - 5) {
      el.currentTime = pendingResume
      state.currentTime = pendingResume
      state.resumedFrom = pendingResume
      // 同步观测基准，否则 timeupdate 会把续播点误判为「进度前进」而提前清 loading，
      // 或反过来卡在缓冲时判断错乱
      lastObservedTime = pendingResume
    }
    pendingResume = 0
  })
  el.addEventListener('play', () => {
    state.playing = true
    state.error = ''
  })
  el.addEventListener('pause', () => {
    state.playing = false
    if (state.current && !state.restored) noteProgress(el.currentTime, true)
  })
  el.addEventListener('waiting', () => {
    state.loading = true
    // 卡在缓冲时，一段时间没有恢复就自动清理连接、切换线路并重载
    scheduleWaitingRecover()
  })
  el.addEventListener('seeked', () => {
    // seek 完成说明目标位置的数据已到位，可视为不再加载
    lastObservedTime = el.currentTime
    state.currentTime = el.currentTime
    state.loading = false
    recoverAttempts = 0
    clearWaitingRetry()
  })
  el.addEventListener('playing', () => {
    state.loading = false
    state.playing = true
    state.error = ''
    recoverAttempts = 0
    clearWaitingRetry()
  })
  el.addEventListener('canplay', () => {
    state.loading = false
    clearWaitingRetry()
  })
  el.addEventListener('ended', () => {
    noteProgress(0, true)
    onEnded()
  })
  el.addEventListener('error', () => {
    onAudioError()
  })
  audio = el
  // 恢复了上次 >100% 的音量时，首次创建媒体元素即建立增益图
  if (state.volume > 1) {
    if (ensureGainGraph(el)) writeVolume(effectiveVolume(), el)
    else {
      state.volume = 1
      el.volume = 1
    }
  }
  return el
}

function playAt(index: number, autoplay = true, resumeOverride?: number): void {
  const len = state.queue.length
  if (len === 0) return
  const i = ((index % len) + len) % len
  const track = state.queue[i]
  if (!track) return
  state.index = i
  shufflePlayed.add(i)
  state.current = track
  state.currentTime = resumeOverride != null ? Math.max(0, resumeOverride) : 0
  state.duration = track.duration || 0
  state.error = ''
  state.usingLow = false
  state.restored = false
  state.loading = true
  lastObservedTime = 0
  recoverAttempts = 0
  recovering = false
  clearWaitingRetry()
  state.resumedFrom = 0
  state.videoFailed = false
  state.needsDownload = !!track.needsDownload
  lastPersistAt = 0

  const key = progressKey()
  const saved = key ? loadProgressMap()[key] : undefined
  pendingResume =
    resumeOverride != null
      ? Math.max(0, resumeOverride)
      : saved && saved.position > 1
        ? saved.position
        : 0
  // 记录本次播放会话（作品 / 分组 / 音轨 / 下标 / 续播秒数）
  saveSessionFromState(pendingResume)
  if (autoplay && state.work) notePlayHistory(state.work, state.group, track, i)

  const el = ensureAudio()
  const src = track.streamUrl || track.lowUrl
  const gen = ++mediaGen
  if (!src) {
    state.loading = false
    state.error = '音频地址为空，请稍后重试'
    return
  }
  if (/^https?:\/\//i.test(src)) {
    // 先探测线路（优先直连，失败自动走代理）再加载，避免卡在不可用的线路上
    void (async () => {
      await prepareMediaSource(src)
      if (gen !== mediaGen) return
      loadIntoElement(el, src, gen, autoplay)
    })()
  } else {
    loadIntoElement(el, src, gen, autoplay)
  }
}

function onPlayRejected(e: unknown): void {
  const name = e instanceof Error ? e.name : ''
  if (name === 'AbortError') return
  if (name === 'NotAllowedError') {
    state.loading = false
    state.playing = false
    state.error = '点击播放按钮开始'
    return
  }
  if (!state.needsDownload && !state.current?.isVideo && recoverAttempts < MAX_AUTO_RECOVER) {
    clearWaitingRetry()
    const freshUrl = recoverAttempts >= 1
    recoverAttempts += 1
    void recoverPlayback(freshUrl, false)
    return
  }
  if (!tryFallback()) {
    state.loading = false
    state.playing = false
    if (state.needsDownload) {
      state.error = '此视频需要先下载才能播放，请点下方「下载此视频」'
    } else if (state.current?.isVideo) {
      state.videoFailed = true
      state.error = '视频播放失败：当前编码无法内嵌播放，可点下方「用外部播放器打开」'
    } else {
      state.error = '音频加载失败：请检查网络，或更换代理节点 / 刷新代理后重试'
    }
  }
}

/** 手动切换高质 / 低质流（保留当前进度与播放状态） */
function setQuality(low: boolean): void {
  const cur = state.current
  if (!cur) return
  const target = low ? cur.lowUrl : cur.streamUrl || cur.lowUrl
  if (!target) return
  const el = ensureAudio()
  const at = el.currentTime > 0 ? el.currentTime : state.currentTime
  const wasPlaying = state.playing
  state.usingLow = low
  state.loading = true
  lastObservedTime = 0
  recoverAttempts = 0
  recovering = false
  clearWaitingRetry()
  pendingResume = at > 0 ? at : 0
  const gen = ++mediaGen
  if (/^https?:\/\//i.test(target)) {
    void (async () => {
      await prepareMediaSource(target)
      if (gen !== mediaGen) return
      loadIntoElement(el, target, gen, wasPlaying)
    })()
  } else {
    loadIntoElement(el, target, gen, wasPlaying)
  }
}

function tryFallback(): boolean {
  const el = audio
  const cur = state.current
  if (!el || !cur) return false
  if (!state.usingLow && cur.lowUrl) {
    state.usingLow = true
    state.loading = true
    lastObservedTime = 0
    recoverAttempts = 0
    recovering = false
    clearWaitingRetry()
    const gen = ++mediaGen
    el.src = cur.lowUrl
    el.playbackRate = state.rate
    el.load()
    void el.play().catch((e: unknown) => {
      if (gen !== mediaGen) return
      const name = e instanceof Error ? e.name : ''
      if (name === 'AbortError') return
      state.loading = false
      state.playing = false
      state.error = '音频加载失败：请检查网络，或更换代理节点 / 刷新代理后重试'
    })
    return true
  }
  return false
}

function onAudioError(): void {
  if (recovering) return
  if (!state.needsDownload && !state.current?.isVideo && recoverAttempts < MAX_AUTO_RECOVER) {
    clearWaitingRetry()
    const freshUrl = recoverAttempts >= 1
    recoverAttempts += 1
    void recoverPlayback(freshUrl, false)
    return
  }
  if (tryFallback()) return
  state.loading = false
  state.playing = false
  if (state.needsDownload) {
    state.error = '此视频需要先下载才能播放，请点下方「下载此视频」'
  } else if (state.current?.isVideo) {
    state.videoFailed = true
    state.error = '视频播放失败：当前编码无法内嵌播放，可点下方「用外部播放器打开」'
  } else {
    state.error = '音频加载失败：请检查网络，或更换代理节点 / 刷新代理后重试'
  }
}

/** 随机模式下已播放过的下标，用于「不循环」模式播完一轮后停止 */
let shufflePlayed = new Set<number>()

function randomOtherIndex(exclude: Set<number> = new Set([state.index])): number {
  const len = state.queue.length
  if (len <= 1) return state.index
  const candidates: number[] = []
  for (let i = 0; i < len; i++) if (!exclude.has(i)) candidates.push(i)
  if (candidates.length === 0) return state.index
  return candidates[Math.floor(Math.random() * candidates.length)]
}

function onEnded(): void {
  if (state.repeat === 'one') {
    const el = ensureAudio()
    el.currentTime = 0
    void el.play().catch(() => undefined)
    return
  }
  next(false)
}

/** 记录播放历史（按音轨粒度，记录分组与音轨 key，便于从历史直接续播） */
function notePlayHistory(
  work: WorkItem,
  group: TrackGroup | null,
  track: TrackItem,
  index: number
): void {
  try {
    const plainWork = JSON.parse(JSON.stringify(work)) as WorkItem
    void window.api.history
      .add({
        work: plainWork,
        playedAt: Date.now(),
        trackTitle: track.title || '',
        trackKey: track.key || '',
        groupKey: group?.key || '',
        groupLabel: group?.label || '',
        trackIndex: index >= 0 ? index : 0
      })
      .then(() => {
        window.dispatchEvent(new Event('happiear:history-changed'))
      })
      .catch(() => undefined)
  } catch {
    // 忽略历史记录失败
  }
}

/** 恢复上次会话：拉取最新音轨列表，定位到上次的分组与音轨后从上次秒数继续播放 */
async function resumeRestoredPlayback(): Promise<void> {
  const s = savedSession.current
  const work = state.work
  if (!s || !work?.id) return
  state.loading = true
  state.error = ''
  try {
    const res = await window.api.tracks.list(work.id)
    if (!res.ok || !res.data) {
      state.loading = false
      state.error = res.message || '恢复播放失败：无法加载音轨列表'
      return
    }
    const groups = res.data.groups
    let group: TrackGroup | undefined = s.groupKey
      ? groups.find((g) => g.key === s.groupKey)
      : undefined
    let idx = group ? group.tracks.findIndex((t) => t.key === s.trackKey) : -1
    if (!group || idx < 0) {
      for (const g of groups) {
        const i = g.tracks.findIndex((t) => t.key === s.trackKey)
        if (i >= 0) {
          group = g
          idx = i
          break
        }
      }
    }
    if (!group) {
      for (const g of groups) {
        const i = g.tracks.findIndex((t) => t.title === s.trackTitle)
        if (i >= 0) {
          group = g
          idx = i
          break
        }
      }
    }
    if (!group) {
      group = groups[0]
      idx = 0
    }
    if (!group || group.tracks.length === 0) {
      state.loading = false
      state.error = '恢复播放失败：该作品没有可播放的音轨'
      return
    }
    if (idx < 0) idx = 0
    const resume = Math.max(0, s.position || 0)
    state.work = work
    state.group = group
    state.queue = group.tracks
    playAt(idx, true, resume)
  } catch (e) {
    state.loading = false
    state.error = e instanceof Error ? e.message : String(e)
  }
}

/** 播放某个作品的某个音轨分组，从 startIndex 开始 */
function playWork(work: WorkItem, group: TrackGroup, startIndex = 0): void {
  shufflePlayed.clear()
  state.work = work
  state.group = group
  state.queue = group.tracks
  notePlayStat(work)
  playAt(startIndex, true)
}

function playTrack(trackIndex: number): void {
  playAt(trackIndex, true)
}

function togglePlay(): void {
  if (!state.current) return
  // 启动恢复的会话尚未加载真实音轨：首次点播放时拉取最新音轨并续播
  if (state.restored) {
    void resumeRestoredPlayback()
    return
  }
  const el = ensureAudio()
  if (el.paused) {
    state.error = ''
    state.loading = true
    if (!state.sleepFading && state.volume > 0) {
      writeVolume(0, el)
      fadeTo(effectiveVolume(), 500)
    }
    void el.play().catch((e: unknown) => {
      const name = e instanceof Error ? e.name : ''
      if (name === 'AbortError') return
      stopFade()
      if (audio) writeVolume(effectiveVolume(), audio)
      state.loading = false
      state.playing = false
      state.error = '点击播放按钮开始'
    })
  } else {
    if (state.sleepFading) {
      el.pause()
      return
    }
    fadeTo(0, 250, () => {
      el.pause()
      writeVolume(effectiveVolume(), el)
    })
  }
}

function next(manual = true): void {
  if (state.queue.length === 0) return
  if (!manual && state.repeat === 'one') {
    const el = ensureAudio()
    el.currentTime = 0
    void el.play().catch(() => undefined)
    return
  }
  const last = state.index === state.queue.length - 1
  if (!manual && state.repeat === 'off' && !state.shuffle && last) {
    state.playing = false
    state.currentTime = 0
    return
  }
  if (state.shuffle) {
    if (!manual && state.repeat === 'off') {
      // 随机 + 不循环：所有曲目各播一次后停止，不再无限随机
      if (shufflePlayed.size >= state.queue.length) {
        state.playing = false
        state.currentTime = 0
        return
      }
      playAt(randomOtherIndex(shufflePlayed), true)
      return
    }
    playAt(randomOtherIndex(new Set([state.index])), true)
    return
  }
  if (last && !manual && state.repeat === 'off') {
    return
  }
  playAt(state.index + 1, true)
}

function prev(): void {
  if (state.queue.length === 0) return
  const el = ensureAudio()
  if (el.currentTime > 3) {
    el.currentTime = 0
    state.currentTime = 0
    noteProgress(0, true)
    return
  }
  if (state.shuffle) {
    playAt(randomOtherIndex(), true)
    return
  }
  playAt(state.index - 1, true)
}

function seek(seconds: number): void {
  if (!state.current) return
  const el = ensureAudio()
  const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : state.duration
  if (!dur || dur <= 0) return
  const t = Math.min(Math.max(0, seconds), dur)
  el.currentTime = t
  state.currentTime = t
  noteProgress(t, true)
}

function setVolume(v: number): void {
  const vol = Math.min(MAX_VOLUME, Math.max(0, v))
  stopFade()
  const el = ensureAudio()
  // 超过 100% 时懒建立增益图；若建立失败则回退到原生上限
  if (vol > 1 && !gainNode) {
    const ok = ensureGainGraph(el)
    if (!ok) {
      state.volume = 1
      state.muted = false
      writeVolume(1, el)
      savePrefs()
      return
    }
  }
  state.volume = vol
  state.muted = vol === 0
  writeVolume(effectiveVolume(), el)
  // 保持原生 muted 同步，避免原生路径与增益路径状态不一致
  el.muted = state.muted
  savePrefs()
}

function toggleMute(): void {
  const el = ensureAudio()
  state.muted = !state.muted
  el.muted = state.muted
  writeVolume(effectiveVolume(), el)
  if (!state.muted && state.volume === 0) {
    state.volume = 0.6
    writeVolume(0.6, el)
    savePrefs()
  }
}

function setRate(rate: number): void {
  const r = RATE_OPTIONS.includes(rate) ? rate : 1
  state.rate = r
  if (audio) audio.playbackRate = r
  savePrefs()
}

function cycleRate(): void {
  const idx = RATE_OPTIONS.indexOf(state.rate)
  setRate(RATE_OPTIONS[(idx + 1 + RATE_OPTIONS.length) % RATE_OPTIONS.length])
}

function finishSleep(): void {
  if (sleepTimer) {
    clearInterval(sleepTimer)
    sleepTimer = null
  }
  state.sleepUntil = null
  state.sleepRemaining = 0
  state.sleepFading = false
  fadeTo(0, 800, () => {
    const el = audio
    if (el) {
      el.pause()
      writeVolume(effectiveVolume(), el)
    }
  })
}

function tickSleep(): void {
  if (!state.sleepUntil) return
  const remain = Math.max(0, Math.ceil((state.sleepUntil - Date.now()) / 1000))
  state.sleepRemaining = remain
  if (remain <= 0) {
    finishSleep()
    return
  }
  if (remain <= 30 && !state.sleepFading) {
    state.sleepFading = true
    fadeTo(0, remain * 1000, () => {
      if (sleepTimer) {
        clearInterval(sleepTimer)
        sleepTimer = null
      }
      state.sleepUntil = null
      state.sleepRemaining = 0
      state.sleepFading = false
      const el = audio
      if (el) {
        el.pause()
        writeVolume(effectiveVolume(), el)
      }
    })
  }
}

/** minutes 为 null / 0 表示关闭睡眠定时 */
function setSleepTimer(minutes: number | null): void {
  if (sleepTimer) {
    clearInterval(sleepTimer)
    sleepTimer = null
  }
  stopFade()
  state.sleepFading = false
  if (audio) writeVolume(effectiveVolume(), audio)
  if (!minutes || minutes <= 0) {
    state.sleepUntil = null
    state.sleepRemaining = 0
    return
  }
  const ms = minutes * 60_000
  state.sleepUntil = Date.now() + ms
  state.sleepRemaining = Math.round(ms / 1000)
  sleepTimer = setInterval(tickSleep, 1000)
}

function toggleShuffle(): void {
  state.shuffle = !state.shuffle
}

function cycleRepeat(): void {
  state.repeat = state.repeat === 'all' ? 'one' : state.repeat === 'one' ? 'off' : 'all'
}

/** 媒体元素的常驻隐藏宿主：播放页卸载或音频播放时把元素放回这里，保证播放不被中断 */
let mediaHome: HTMLElement | null = null
function getMediaHome(): HTMLElement {
  if (!mediaHome) {
    mediaHome = document.createElement('div')
    mediaHome.style.cssText =
      'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;left:-9999px;top:0;'
    document.body.appendChild(mediaHome)
  }
  return mediaHome
}

/**
 * 把媒体元素挂到指定容器以显示画面。
 * 传 null 则放回隐藏宿主（仅输出声音）。移动元素不会中断播放。
 */
export function showMediaIn(host: HTMLElement | null): void {
  const el = ensureAudio()
  const target = host ?? getMediaHome()
  if (el.parentElement !== target) target.appendChild(el)
}

/** 供播放页挂载画面用：返回当前媒体元素（首次调用会创建） */
export function getMediaElement(): HTMLVideoElement {
  return ensureAudio()
}

/** 关闭卡住提醒弹窗时清除 stuck 标志 */
export function dismissStuck(): void {
  state.stuck = false
}

/** 供卡顿提醒弹窗的「重试」按钮调用：清空旧连接与失败线路，重新获取音频地址并探测线路 */
export function retryLoad(): void {
  state.stuck = false
  recoverAttempts = 0
  void recoverPlayback(true, true)
}

/** 读取某作品 / 音轨上次未听完的进度（秒） */
export function getSavedProgress(workId: string, trackKey: string): number {
  if (!workId || !trackKey) return 0
  const item = loadProgressMap()[`${workId}::${trackKey}`]
  return item && typeof item.position === 'number' ? item.position : 0
}

/** 读取某作品上次播放的分组 / 音轨 / 秒数（用于详情页恢复选中分组） */
export function getSessionForWork(
  workId: string
): { groupKey: string; trackKey: string; position: number } | null {
  if (!workId) return null
  if (state.work?.id === workId && state.current?.key) {
    return {
      groupKey: state.group?.key || '',
      trackKey: state.current.key,
      position: state.currentTime || 0
    }
  }
  const s = savedSession.current
  if (s && s.work.id === workId) {
    return { groupKey: s.groupKey, trackKey: s.trackKey, position: s.position }
  }
  return null
}

window.addEventListener('beforeunload', () => {
  const el = audio
  if (el && state.current && !state.restored) noteProgress(el.currentTime, true)
})

// 切换域名前立即保存当前播放进度，新域名下继续播放/继续聆听不会丢位置
window.addEventListener('happiear:host-changing', () => {
  const el = audio
  if (el && state.current && !state.restored) noteProgress(el.currentTime, true)
})

export function usePlayer() {
  return {
    state,
    playWork,
    playTrack,
    togglePlay,
    getSavedProgress,
    getSessionForWork,
    next,
    prev,
    seek,
    setVolume,
    toggleMute,
    setRate,
    cycleRate,
    setQuality,
    setSleepTimer,
    toggleShuffle,
    cycleRepeat
  }
}
