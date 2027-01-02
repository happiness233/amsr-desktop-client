<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import type {
  PlaylistItem,
  SameEditionMatch,
  TrackGroup,
  TrackItem,
  WorkItem
} from '../../../shared/types'
import { ICONS } from '../icons'
import { useSession } from '../composables/useSession'
import { useCopy } from '../composables/useCopy'
import { usePlayer } from '../composables/usePlayer'
import { formatTime } from '../utils/format'
import { vaMatchesPlaylist } from '../utils/fuzzyMatch'
import NetworkErrorHint from '../components/NetworkErrorHint.vue'
import { getFavoriteRating, setFavoriteRating } from '../composables/useWorkNotes'
import { hostEpoch, onHostChanged } from '../composables/useHostChange'

const props = defineProps<{ work: WorkItem }>()
const emit = defineEmits<{
  (e: 'back'): void
  (e: 'search', keyword: string): void
  (e: 'open-playlist', playlist: PlaylistItem): void
  (e: 'open-work', work: WorkItem): void
}>()

const { state: session } = useSession()
const { copyText, showToast } = useCopy()
const player = usePlayer()

const loading = ref(true)
const error = ref('')
const groups = ref<TrackGroup[]>([])
const activeGroup = ref(0)
const heroBroken = ref(false)

const currentGroup = computed<TrackGroup | null>(() => groups.value[activeGroup.value] ?? null)
const tracks = computed<TrackItem[]>(() => currentGroup.value?.tracks ?? [])

const sameGroup = computed(
  () =>
    player.state.work?.id === props.work.id &&
    !!player.state.group &&
    player.state.group.key === currentGroup.value?.key
)

/** 当前选中分组的总时长（不同分组是同一批音轨的不同版本，不能累加） */
const totalDuration = computed(() => {
  let total = 0
  for (const t of tracks.value) total += Number(t.duration ?? 0) || 0
  return total
})

/* ---------- 音轨筛选 / 排序 / 批量下载 ---------- */
const trackQuery = ref('')
const trackKind = ref<'all' | 'audio' | 'video'>('all')
const trackSub = ref<'all' | 'with' | 'without'>('all')
const trackSort = ref<'default' | 'durAsc' | 'durDesc' | 'name'>('default')

const trackView = computed(() => {
  const kw = trackQuery.value.trim().toLowerCase()
  const list = tracks.value
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => {
      if (kw && !t.title.toLowerCase().includes(kw)) return false
      if (trackKind.value === 'video' && !t.isVideo) return false
      if (trackKind.value === 'audio' && t.isVideo) return false
      if (trackSub.value === 'with' && !t.subtitleUrl) return false
      if (trackSub.value === 'without' && t.subtitleUrl) return false
      return true
    })
  if (trackSort.value === 'durAsc') list.sort((a, b) => a.t.duration - b.t.duration)
  else if (trackSort.value === 'durDesc') list.sort((a, b) => b.t.duration - a.t.duration)
  else if (trackSort.value === 'name') list.sort((a, b) => a.t.title.localeCompare(b.t.title, 'zh-CN'))
  return list
})

const downloadableTracks = computed(() =>
  tracks.value.filter((t) => t.needsDownload && t.downloadUrl)
)
const downloadBusy = ref(false)
async function downloadTracks(): Promise<void> {
  if (downloadBusy.value || downloadableTracks.value.length === 0) return
  downloadBusy.value = true
  try {
    const urls = downloadableTracks.value.map((t) => t.downloadUrl).filter(Boolean)
    const res = await window.api.aria2.add(urls)
    showToast(res.ok ? `已提交 ${urls.length} 个下载任务` : res.message || '提交下载失败')
  } catch (e) {
    showToast(e instanceof Error ? e.message : String(e))
  } finally {
    downloadBusy.value = false
  }
}

async function loadTracks(): Promise<void> {
  const startEpoch = hostEpoch()
  loading.value = true
  error.value = ''
  try {
    const res = await window.api.tracks.list(props.work.id)
    if (startEpoch !== hostEpoch()) return
    if (res.ok && res.data) {
      groups.value = res.data.groups
      // 恢复上次为该作品选中的音轨分组（没有记录时默认第一组）
      const sess = player.getSessionForWork(props.work.id)
      let gi = 0
      if (sess?.groupKey) {
        const found = res.data.groups.findIndex((g) => g.key === sess.groupKey)
        if (found >= 0) gi = found
      }
      activeGroup.value = gi
    } else {
      groups.value = []
      error.value = res.message || '加载音轨失败'
    }
  } catch (e) {
    if (startEpoch !== hostEpoch()) return
    groups.value = []
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

function isCurrentTrack(t: TrackItem): boolean {
  return player.state.work?.id === props.work.id && player.state.current?.key === t.key
}

function onTrackClick(t: TrackItem, index: number): void {
  if (isCurrentTrack(t)) {
    if (!player.state.playing) {
      const saved = player.getSavedProgress(props.work.id, t.key)
      if (saved > 1 && player.state.currentTime < 2) player.seek(saved)
    }
    player.togglePlay()
    return
  }
  const g = currentGroup.value
  if (g) player.playWork(props.work, g, index)
}

function playAll(): void {
  const g = currentGroup.value
  if (!g || g.tracks.length === 0) return
  if (sameGroup.value && player.state.current) {
    // 暂停在开头但历史有未听完进度时，先跳到上次位置再继续播放
    if (!player.state.playing) {
      const saved = player.getSavedProgress(props.work.id, player.state.current.key)
      if (saved > 1 && player.state.currentTime < 2) player.seek(saved)
    }
    player.togglePlay()
    return
  }
  player.playWork(props.work, g, 0)
}

const playAllLabel = computed(() => {
  if (loading.value) return '加载音轨中…'
  if (tracks.value.length === 0) return '暂无可播放音轨'
  if (sameGroup.value && player.state.current) {
    return player.state.playing ? '暂停播放' : '继续播放'
  }
  return `播放全部 · ${tracks.value.length} 首`
})

const playAllDisabled = computed(() => loading.value || tracks.value.length === 0)

const tagsText = computed(() => props.work.tags.slice(0, 5))
const vasText = computed(() => props.work.vas.join(' / '))

function searchRelated(kind: 'tag' | 'circle' | 'va', value: string): void {
  const v = value.trim()
  if (!v) return
  const label = kind === 'tag' ? '标签' : kind === 'circle' ? '社团' : '声优'
  emit('search', `$${label}:${v}$`)
}

function copyRj(): void {
  if (session.nonPrivate) return
  void copyText(props.work.rj, 'RJ 号')
}
function copyTitle(): void {
  if (session.nonPrivate) return
  void copyText(props.work.title, '作品名')
}
function copyVa(va: string): void {
  if (session.nonPrivate) return
  void copyText(va, '声优')
}

/* ---------- 收藏 ---------- */
// 列表接口不返回 userRating，收藏态一律以 favorites.ids 异步结果为准，避免初值误判
const favOn = ref(false)
const favKnown = ref(false)
const favBusy = ref(false)
const favMsg = ref('')
const favRating = ref<number | null>(null)

async function toggleFav(): Promise<void> {
  if (favBusy.value || !favKnown.value || !props.work.id) return
  favBusy.value = true
  favMsg.value = ''
  try {
    const nextRating = favOn.value ? null : (favRating.value ?? 5)
    const res = await window.api.favorites.set(props.work.id, nextRating)
    if (res.ok) {
      favOn.value = !favOn.value
      favRating.value = favOn.value ? nextRating : null
      setFavoriteRating(props.work.id, favOn.value ? nextRating : null)
      favMsg.value = res.message
      if (favOn.value && nextRating && nextRating !== 5) {
        favMsg.value = `已收藏（${nextRating} 星）`
      }
      void loadSameEditions(true)
    } else {
      favMsg.value = res.message || '操作失败'
    }
  } catch (e) {
    favMsg.value = e instanceof Error ? e.message : String(e)
  } finally {
    favBusy.value = false
  }
}

/** 直接点星星：按该星级收藏；已收藏时更新评分 */
async function rateFav(n: number): Promise<void> {
  if (favBusy.value || !favKnown.value || !props.work.id) return
  favBusy.value = true
  favMsg.value = ''
  try {
    const res = await window.api.favorites.set(props.work.id, n)
    if (res.ok) {
      favOn.value = true
      favRating.value = n
      setFavoriteRating(props.work.id, n)
      favMsg.value = `已收藏（${n} 星）`
      void loadSameEditions(true)
    } else {
      favMsg.value = res.message || '操作失败'
    }
  } catch (e) {
    favMsg.value = e instanceof Error ? e.message : String(e)
  } finally {
    favBusy.value = false
  }
}

/* ---------- 外部页面 ---------- */
async function openDlsite(): Promise<void> {
  if (!props.work.rj || session.nonPrivate) return
  try {
    await window.api.app.openDlsite(props.work.rj)
  } catch {
    // 打开失败时保持当前页面不变
  }
}

async function openOrigin(): Promise<void> {
  if (!props.work.rj || session.nonPrivate) return
  try {
    await window.api.app.openOrigin(props.work.rj)
  } catch {
    // 打开失败时保持当前页面不变
  }
}

/* ---------- 加入播放列表 ---------- */
const showAdd = ref(false)
const addLoading = ref(false)
const addErr = ref('')
const addBusyId = ref('')
const addPlaylists = ref<PlaylistItem[]>([])
/** 在加入弹窗内新建播放列表（创建后自动加入当前作品） */
const showCreateInAdd = ref(false)
const createName = ref('')
const createBusy = ref(false)
/** 加入弹窗内搜索播放列表 */
const addSearch = ref('')
const filteredAddPlaylists = computed(() => {
  const kw = addSearch.value.trim().toLowerCase()
  if (!kw) return addPlaylists.value
  return addPlaylists.value.filter((p) => (p.name || '').toLowerCase().includes(kw))
})

function plTitle(p: PlaylistItem): string {
  if (p.name === '__SYS_PLAYLIST_LIKED') return '我喜欢的'
  if (p.name === '__SYS_PLAYLIST_MARKED') return '我标记的'
  return p.name
}

/** 加载播放列表及当前作品的加入状态，供弹窗与「声优歌单」共用 */
async function loadPlaylistStatus(): Promise<void> {
  const res = await window.api.playlists.workStatus(props.work.id)
  if (res.ok && res.data) {
    addPlaylists.value = res.data.playlists.filter((p) => !p.name.startsWith('__SYS_PLAYLIST'))
  } else {
    addPlaylists.value = []
    addErr.value = res.message || '加载播放列表失败'
  }
}

async function openAdd(): Promise<void> {
  addErr.value = ''
  addSearch.value = ''
  showCreateInAdd.value = false
  createName.value = ''
  showAdd.value = true
  addLoading.value = true
  try {
    await loadPlaylistStatus()
  } catch (e) {
    addPlaylists.value = []
    addErr.value = e instanceof Error ? e.message : String(e)
  } finally {
    addLoading.value = false
  }
}

/** 歌单别名映射（独立文件），用于模糊匹配与手动兜底 */
const aliases = ref<Record<string, string[]>>({})

async function loadAliases(): Promise<void> {
  try {
    aliases.value = await window.api.playlistAliases.get()
  } catch {
    aliases.value = {}
  }
}

/** 按当前作品声优模糊匹配歌单：歌单名 + 该歌单绑定的别名，任一命中即算 */
const vaPlaylists = computed<PlaylistItem[]>(() => {
  const vas = props.work.vas.map((v) => v.trim()).filter(Boolean)
  if (vas.length === 0) return []
  return addPlaylists.value.filter((p) => {
    const name = p.name.trim()
    if (!name) return false
    const extra = aliases.value[p.id] ?? []
    return vas.some((va) => vaMatchesPlaylist(va, name, extra))
  })
})

/** 跳转目标：优先已包含本作品的声优歌单，否则取第一个匹配的歌单 */
const vaPlaylistTarget = computed<PlaylistItem | null>(
  () => vaPlaylists.value.find((p) => p.exist) ?? vaPlaylists.value[0] ?? null
)

/** 直接打开该声优的播放列表；没有匹配歌单时给出提示 */
async function openVaPlaylist(): Promise<void> {
  if (!vaPlaylistTarget.value) {
    // 手动绑定或歌单刚创建后，先刷新一次再判断，避免读到旧数据
    try {
      await loadPlaylistStatus()
      await loadAliases()
    } catch {
      // 忽略刷新失败，仍按当前结果给出提示
    }
  }
  const target = vaPlaylistTarget.value
  if (target) {
    emit('open-playlist', target)
    return
  }
  showToast(
    props.work.vas.length
      ? '暂无该作品声优的播放列表，可点声优后的「绑」手动绑定'
      : '该作品没有声优信息'
  )
}

/** 手动绑定弹窗：把某个声优绑定到指定歌单（写入独立映射文件） */
const showBind = ref(false)
const bindVa = ref('')
const bindBusy = ref('')
const bindMsg = ref('')

function openBind(va: string): void {
  if (session.nonPrivate) return
  bindVa.value = va
  bindMsg.value = ''
  showBind.value = true
}

function isVaBound(p: PlaylistItem, va: string): boolean {
  return (aliases.value[p.id] ?? []).includes(va)
}

/** 某声优是否已绑定到任意歌单（用于「绑/已绑」状态显示） */
function vaBoundCount(va: string): number {
  const v = va.trim()
  if (!v) return 0
  return Object.values(aliases.value).reduce((n, list) => n + (list.includes(v) ? 1 : 0), 0)
}

/** 声优旁按钮：已绑定则直接一键解除全部绑定；未绑定则打开绑定弹窗 */
async function toggleVaBind(va: string): Promise<void> {
  if (session.nonPrivate) return
  const count = vaBoundCount(va)
  if (count === 0) {
    openBind(va)
    return
  }
  try {
    for (const [pid, list] of Object.entries(aliases.value)) {
      if (list.includes(va)) await window.api.playlistAliases.remove(pid, va)
    }
    aliases.value = await window.api.playlistAliases.get()
    showToast(`已解除「${va}」的全部歌单绑定`)
  } catch (e) {
    showToast(e instanceof Error ? e.message : String(e))
  }
}

async function toggleBind(p: PlaylistItem): Promise<void> {
  if (bindBusy.value || !bindVa.value) return
  bindBusy.value = p.id
  bindMsg.value = ''
  try {
    if (isVaBound(p, bindVa.value)) {
      await window.api.playlistAliases.remove(p.id, bindVa.value)
      const msg = `已解除与《${plTitle(p)}》的绑定`
      bindMsg.value = msg
      showToast(msg)
    } else {
      await window.api.playlistAliases.add(p.id, bindVa.value)
      const msg = `已绑定《${plTitle(p)}》`
      bindMsg.value = msg
      showToast(msg)
    }
    aliases.value = await window.api.playlistAliases.get()
  } catch (e) {
    bindMsg.value = e instanceof Error ? e.message : String(e)
    showToast(bindMsg.value)
  } finally {
    bindBusy.value = ''
  }
}

/** 一键把当前作品加入所有尚未加入的声优歌单 */
async function addToAllVaPlaylists(): Promise<void> {
  if (!props.work.id) return
  const targets = vaPlaylists.value.filter((p) => !p.exist)
  if (targets.length === 0) return
  addErr.value = ''
  let added = 0
  for (const p of targets) {
    try {
      const res = await window.api.playlist.addWorks(p.id, [props.work.id])
      if (res.ok) {
        p.exist = true
        p.worksCount = (p.worksCount || 0) + 1
        added += 1
      }
    } catch {
      // 单个失败不影响其他
    }
  }
  favMsg.value = added > 0 ? `已加入 ${added} 个声优歌单` : '加入失败，请稍后重试'
  if (added > 0) void loadSameEditions(true)
}

/** 点击列表项：已加入则移出，未加入则加入；成功后仅就地更新状态，不关闭弹窗 */
async function togglePlaylist(p: PlaylistItem): Promise<void> {
  if (addBusyId.value || !props.work.id) return
  addBusyId.value = p.id
  addErr.value = ''
  const wasAdded = !!p.exist
  try {
    const res = wasAdded
      ? await window.api.playlist.removeWorks(p.id, [props.work.id])
      : await window.api.playlist.addWorks(p.id, [props.work.id])
    if (res.ok) {
      p.exist = !wasAdded
      p.worksCount = Math.max(0, (p.worksCount || 0) + (wasAdded ? -1 : 1))
      favMsg.value = wasAdded
        ? `已从《${session.nonPrivate ? '已隐藏' : plTitle(p)}》移出`
        : `已加入《${session.nonPrivate ? '已隐藏' : plTitle(p)}》`
      void loadSameEditions(true)
    } else {
      addErr.value = res.message || (wasAdded ? '移出失败' : '加入失败')
    }
  } catch (e) {
    addErr.value = e instanceof Error ? e.message : String(e)
  } finally {
    addBusyId.value = ''
  }
}

/** 新建播放列表并把当前作品加入其中（一步到位） */
async function createAndAddPlaylist(): Promise<void> {
  const name = createName.value.trim()
  if (!name || createBusy.value || !props.work.id) return
  addErr.value = ''
  // 本地已有同名列表时不重复创建，直接提示
  const lower = name.toLowerCase()
  if (addPlaylists.value.some((p) => (p.name || '').trim().toLowerCase() === lower)) {
    addErr.value = '该播放列表已创建，请勿重复新建'
    return
  }
  createBusy.value = true
  try {
    const res = await window.api.playlist.create({
      name,
      description: '',
      privacy: 0,
      works: [props.work.id]
    })
    if (res.ok) {
      createName.value = ''
      showCreateInAdd.value = false
      // 重新拉取列表与加入状态，让新列表立刻出现在弹窗里
      await loadPlaylistStatus()
      favMsg.value = `已新建《${session.nonPrivate ? '已隐藏' : name}》并加入该作品`
      void loadSameEditions(true)
    } else {
      addErr.value = res.message || '新建播放列表失败'
    }
  } catch (e) {
    addErr.value = e instanceof Error ? e.message : String(e)
  } finally {
    createBusy.value = false
  }
}

async function refreshFavorite(): Promise<void> {
  if (!props.work.id) return
  try {
    const res = await window.api.favorites.ids()
    if (res.ok && res.data) {
      favOn.value = res.data.includes(props.work.id) || (props.work.userRating ?? 0) > 0
      favKnown.value = true
      favRating.value = getFavoriteRating(props.work.id) ?? (props.work.userRating ?? null)
    }
  } catch {
    // 忽略收藏状态检查失败
  }
}

/* ---------- 同源作品（简繁 / 日文版本） ---------- */
const sameEditions = ref<SameEditionMatch[]>([])
const sameEditionBusy = ref(false)
let sameEditionReloadPending = false
let stopSameEditionListener: (() => void) | null = null

async function loadSameEditions(force = false): Promise<void> {
  if (sameEditionBusy.value) {
    sameEditionReloadPending = true
    return
  }
  sameEditionBusy.value = true
  try {
    // 必须传纯对象：Vue 响应式 Proxy 无法通过 IPC 结构化克隆
    const plain = JSON.parse(JSON.stringify(props.work)) as WorkItem
    sameEditions.value = await window.api.works.sameEdition(plain, force)
  } catch (e) {
    console.error('[same-edition] 查询失败', e)
    sameEditions.value = []
  } finally {
    sameEditionBusy.value = false
    if (sameEditionReloadPending) {
      sameEditionReloadPending = false
      void loadSameEditions(force)
    }
  }
}

function sameEditionText(m: SameEditionMatch): string {
  const status: string[] = []
  if (m.inFavorites) status.push('已收藏')
  if (m.playlistNames.length) {
    status.push(
      m.playlistNames.length === 1
        ? `在「${m.playlistNames[0]}」`
        : `在「${m.playlistNames[0]}」等 ${m.playlistNames.length} 个歌单`
    )
  }
  const label = m.edition ? `该作品的${m.edition}版` : '该作品其他版本'
  return `${status.join(' · ')}：${label} · ${m.work.rj || ''}`
}

let stopHostChanged: (() => void) | null = null
onMounted(() => {
  void loadTracks()
  void refreshFavorite()
  // 先加载播放列表（会清理无效歌单别名），再读别名映射，避免读到未清理的旧数据
  void loadPlaylistStatus()
    .catch(() => undefined)
    .finally(() => loadAliases())
  void loadSameEditions()
  // 收藏或歌单变动后，后台标签里的详情页也要刷新同源提示
  stopSameEditionListener = window.api.works.onSameEditionChanged(() => {
    void loadSameEditions()
  })
  // 切换域名后原地刷新本作品数据（不停止当前播放，不改变所选分组）
  stopHostChanged = onHostChanged(() => {
    void loadTracks()
    void refreshFavorite()
    void loadPlaylistStatus()
      .catch(() => undefined)
      .finally(() => loadAliases())
    void loadSameEditions(true)
  })
})

onUnmounted(() => {
  stopSameEditionListener?.()
  stopSameEditionListener = null
  stopHostChanged?.()
  stopHostChanged = null
})
</script>

<template>
  <div class="detail">
    <div class="topbar">
      <button type="button" class="back" @click="emit('back')">
        <span class="back-ico" v-html="ICONS.arrowRight"></span>
        返回
      </button>
      <span class="crumb">作品详情</span>
    </div>

    <div class="scroll">
      <!-- 头部信息 -->
      <section class="hero">
        <div class="poster" :class="{ masked: session.nonPrivate }">
          <template v-if="session.nonPrivate">
            <div class="masked-tile">
              <span v-html="ICONS.eyeOff"></span>
              <em>封面已隐藏</em>
            </div>
          </template>
          <template v-else>
            <img
              v-if="(work.mainCover || work.cover) && !heroBroken"
              :src="work.mainCover || work.cover"
              alt=""
              referrerpolicy="no-referrer"
              @error="heroBroken = true"
            />
            <div v-else class="poster-fallback">{{ work.title.slice(0, 1) }}</div>
          </template>
        </div>

        <div class="hero-info">
          <div class="meta-line">
            <span
              v-if="!session.nonPrivate"
              class="rj-tag copyable"
              title="点击复制 RJ 号"
              @click="copyRj"
              >{{ work.rj }}</span
            >
            <span v-if="work.release">发售 {{ work.release }}</span>
            <span v-if="totalDuration > 0">总长 {{ formatTime(totalDuration) }}</span>
            <span v-if="work.rate > 0">评分 {{ work.rate.toFixed(2) }}</span>
            <span v-if="work.dlCount">销量 {{ work.dlCount }}</span>
          </div>

          <h1
            :class="{ masked: session.nonPrivate, copyable: !session.nonPrivate }"
            :title="session.nonPrivate ? '名称已隐藏' : '点击复制作品名'"
            @click="copyTitle"
          >
            {{ session.nonPrivate ? '名称已隐藏' : work.title }}
          </h1>

          <div v-if="!session.nonPrivate && work.circle" class="circle-line">
            {{ work.circle }}
          </div>

          <!-- 标签 -->
          <div class="tags">
            <template v-if="session.nonPrivate">
              <span class="tag muted">标签已隐藏</span>
            </template>
            <template v-else>
              <span v-for="t in tagsText" :key="t" class="tag">{{ t }}</span>
              <span v-if="tagsText.length === 0" class="tag muted">暂无标签</span>
            </template>
          </div>

          <div v-if="!session.nonPrivate && work.vas.length" class="vas-line">
            <span class="vas-prefix">声优：</span>
            <span class="va-items">
              <span v-for="(va, i) in work.vas" :key="i" class="va-item">
                <span class="va-copy" title="点击复制声优" @click="copyVa(va)">{{ va }}</span>
                <button
                  type="button"
                  class="va-bind-btn"
                  :class="{ bound: vaBoundCount(va) > 0 }"
                  :title="
                    vaBoundCount(va) > 0
                      ? `已绑定 ${vaBoundCount(va)} 个歌单，点击一键解除`
                      : '绑定歌单（自动匹配不到时用）'
                  "
                  @click="toggleVaBind(va)"
                >
                  {{ vaBoundCount(va) > 0 ? `已绑 ${vaBoundCount(va)}` : '绑' }}
                </button>
                <span v-if="i < work.vas.length - 1" class="va-sep">/</span>
              </span>
            </span>
          </div>

          <!-- 按声优匹配歌单：可单个加入/移出，也可一键加入全部 -->
          <div v-if="!session.nonPrivate && vaPlaylists.length" class="va-playlists">
            <span class="va-pl-label">声优歌单</span>
            <button
              v-for="p in vaPlaylists"
              :key="p.id"
              type="button"
              class="va-pl-chip"
              :class="{ added: p.exist }"
              :disabled="addBusyId === p.id"
              :title="p.exist ? '点击移出该歌单' : '点击加入该歌单'"
              @click="togglePlaylist(p)"
            >
              {{ p.exist ? '✓ ' : '+ ' }}{{ plTitle(p) }}
            </button>
            <button
              v-if="vaPlaylists.some((p) => !p.exist)"
              type="button"
              class="va-pl-all"
              @click="addToAllVaPlaylists"
            >
              一键加入全部
            </button>
          </div>

          <!-- 声优歌单功能说明（右侧） -->
          <div v-if="!session.nonPrivate" class="va-help">
            <div class="va-help-title">关于声优歌单</div>
            <div class="va-help-row">
              <span class="va-help-tag auto">自动匹配</span>
              <span>按作品声优自动识别同名歌单，绿色「✓」表示已加入，点一下可移出。</span>
            </div>
            <div class="va-help-row">
              <span class="va-help-tag manual">手动绑定</span>
              <span>自动匹配不到时，点声优后的「绑」指定歌单；已绑定后再点可一键解除。</span>
            </div>
            <div class="va-help-row">
              <span class="va-help-tag tip">提示</span>
              <span>绑定只在本机，不上传；随备份一起导出导入。</span>
            </div>
          </div>

          <div v-if="!session.nonPrivate" class="related">
            <span class="related-label">相关推荐</span>
            <button
              v-if="work.circle"
              type="button"
              class="related-chip"
              @click="searchRelated('circle', work.circle)"
            >
              同社团
            </button>
            <button
              v-for="va in work.vas.slice(0, 2)"
              :key="va"
              type="button"
              class="related-chip"
              @click="searchRelated('va', va)"
            >
              同声优 · {{ va }}
            </button>
            <button
              v-for="tag in work.tags.slice(0, 2)"
              :key="tag"
              type="button"
              class="related-chip"
              @click="searchRelated('tag', tag)"
            >
              同标签 · {{ tag }}
            </button>
          </div>

          <!-- 同源版本提示：收藏 / 播放列表中已有该作品的其他语言版本 -->
          <div v-if="!session.nonPrivate" class="same-editions">
            <template v-if="sameEditionBusy && sameEditions.length === 0">
              <span class="same-ed-label">正在检查同源版本…</span>
            </template>
            <template v-else-if="sameEditions.length">
              <span class="same-ed-label">同源版本</span>
              <button
                v-for="m in sameEditions"
                :key="m.work.id"
                type="button"
                class="same-ed-chip"
                :title="`点击打开 ${m.work.rj} 详情`"
                @click="emit('open-work', m.work)"
              >
                {{ sameEditionText(m) }}
              </button>
            </template>
            <span v-else class="same-ed-label">当前无同源</span>
          </div>

          <div class="actions">
            <button type="button" class="btn-play" :disabled="playAllDisabled" @click="playAll">
              <span class="btn-ico" v-html="ICONS.play"></span>
              {{ playAllLabel }}
            </button>
            <button
              type="button"
              class="btn-fav"
              :class="{ on: favOn }"
              :disabled="favBusy || !favKnown || !work.id"
              @click="toggleFav"
            >
              <span class="btn-ico" v-html="ICONS.heart"></span>
              {{ favOn ? '已收藏' : '收藏' }}
            </button>
            <span v-if="work.id" class="fav-stars" title="按星级收藏 / 更新我的评分">
              <button
                v-for="n in 5"
                :key="n"
                type="button"
                class="fav-star"
                :class="{ on: (favRating ?? 0) >= n }"
                :disabled="favBusy || !favKnown"
                :title="`${n} 星`"
                @click="rateFav(n)"
              >
                ★
              </button>
            </span>
            <button
              type="button"
              class="btn-fav"
              :disabled="!work.id"
              @click="openAdd"
            >
              <span class="btn-ico" v-html="ICONS.playlists"></span>
              加入播放列表
            </button>
            <button
              v-if="!session.nonPrivate"
              type="button"
              class="btn-va-pl"
              :class="{ none: !vaPlaylistTarget }"
              :title="
                vaPlaylistTarget
                  ? `打开「${plTitle(vaPlaylistTarget)}」${vaPlaylists.length > 1 ? `（共 ${vaPlaylists.length} 个匹配歌单）` : ''}`
                  : '暂无该作品声优的播放列表'
              "
              @click="openVaPlaylist"
            >
              <span class="btn-ico" v-html="ICONS.arrowRight"></span>
              声优歌单
            </button>
            <button
              v-if="work.rj && !session.nonPrivate"
              type="button"
              class="btn-origin"
              title="在原网站打开作品页"
              @click="openOrigin"
            >
              <span class="btn-ico">↗</span>
              原网站
            </button>
            <button
              v-if="work.rj && !session.nonPrivate"
              type="button"
              class="btn-dlsite"
              title="在 DLsite 打开商品页"
              @click="openDlsite"
            >
              <span class="btn-ico">↗</span>
              在 DLsite 打开
            </button>
            <span v-if="favMsg" class="fav-msg">{{ favMsg }}</span>
          </div>

          <div v-if="session.nonPrivate" class="mask-note">
            <span v-html="ICONS.eyeOff"></span>
            非私人模式开启中：封面、标签与名称已隐藏
          </div>
        </div>
      </section>

      <!-- 音轨列表 -->
      <section class="tracks-card">
        <div class="tracks-head">
          <div class="tracks-title">
            <h2>音轨</h2>
            <span v-if="!loading && !error" class="tracks-count">{{ tracks.length }} 首</span>
            <button
              v-if="!loading && !error && downloadableTracks.length"
              type="button"
              class="track-dl-btn"
              :disabled="downloadBusy"
              title="把需要下载才能播放的音轨提交到 aria2 / Motrix"
              @click="downloadTracks"
            >
              {{ downloadBusy ? '提交中…' : `下载需下载音轨（${downloadableTracks.length}）` }}
            </button>
          </div>
          <div v-if="groups.length > 1" class="group-switch">
            <button
              v-for="(g, gi) in groups"
              :key="g.key"
              type="button"
              class="group-chip"
              :class="{ active: gi === activeGroup }"
              @click="activeGroup = gi"
            >
              {{ g.label }}
              <em>{{ g.tracks.length }}</em>
            </button>
          </div>
        </div>

        <!-- 加载中 -->
        <div v-if="loading" class="rows" aria-hidden="true">
          <div v-for="i in 6" :key="i" class="sk-row"></div>
        </div>

        <!-- 错误 -->
        <div v-else-if="error" class="state">
          <span class="state-ico" v-html="ICONS.alert"></span>
          <div class="state-title">音轨加载失败</div>
          <div class="state-msg">{{ error }}</div>
          <NetworkErrorHint />
          <button type="button" class="btn-retry" @click="loadTracks">重试</button>
        </div>

        <!-- 音轨筛选 -->
        <div v-else-if="tracks.length > 0" class="track-tools">
          <input v-model="trackQuery" type="text" placeholder="搜索音轨名…" spellcheck="false" />
          <div class="tt-group">
            <button type="button" :class="{ on: trackKind === 'all' }" @click="trackKind = 'all'">全部</button>
            <button type="button" :class="{ on: trackKind === 'audio' }" @click="trackKind = 'audio'">音频</button>
            <button type="button" :class="{ on: trackKind === 'video' }" @click="trackKind = 'video'">视频</button>
          </div>
          <div class="tt-group">
            <button type="button" :class="{ on: trackSub === 'all' }" @click="trackSub = 'all'">字幕不限</button>
            <button type="button" :class="{ on: trackSub === 'with' }" @click="trackSub = 'with'">有字幕</button>
            <button type="button" :class="{ on: trackSub === 'without' }" @click="trackSub = 'without'">无字幕</button>
          </div>
          <select v-model="trackSort" class="tt-sort">
            <option value="default">默认顺序</option>
            <option value="durAsc">时长从短到长</option>
            <option value="durDesc">时长从长到短</option>
            <option value="name">按名称</option>
          </select>
          <span class="tt-count">{{ trackView.length }}/{{ tracks.length }}</span>
        </div>

        <!-- 音轨 -->
        <div v-if="!loading && !error" class="rows">
          <div v-if="trackView.length === 0" class="tt-empty">没有符合筛选条件的音轨</div>
          <button
            v-for="{ t, i } in trackView"
            :key="t.key"
            type="button"
            class="track-row"
            :class="{ active: isCurrentTrack(t) }"
            @click="onTrackClick(t, i)"
          >
            <span class="t-idx">
              <span v-if="isCurrentTrack(t) && player.state.playing" class="eq">
                <i></i><i></i><i></i>
              </span>
              <span v-else-if="isCurrentTrack(t)" class="tiny-ico" v-html="ICONS.play"></span>
              <template v-else>{{ i + 1 }}</template>
            </span>
            <span class="t-title" :class="{ masked: session.nonPrivate }">
              {{ session.nonPrivate ? '名称已隐藏' : t.title }}
            </span>
            <span v-if="t.isVideo" class="t-badge video">视频</span>
            <span v-if="t.needsDownload" class="t-badge download">需下载</span>
            <span v-if="!session.nonPrivate && t.subtitleUrl" class="t-badge">VTT</span>
            <span class="t-dur">{{ t.duration > 0 ? formatTime(t.duration) : '--:--' }}</span>
          </button>
        </div>
      </section>
    </div>

    <Transition name="modal">
      <div v-if="showAdd" class="add-mask" @click.self="showAdd = false">
        <div class="add-dialog">
          <div class="add-head">
            <h3>加入播放列表</h3>
            <button type="button" class="add-close" title="关闭" @click="showAdd = false">
              <span v-html="ICONS.closeX"></span>
            </button>
          </div>
          <div v-if="addLoading" class="add-empty">加载播放列表…</div>
          <template v-else>
            <div v-if="addPlaylists.length > 0" class="add-search-wrap">
              <input
                v-model="addSearch"
                type="text"
                class="add-search"
                placeholder="搜索播放列表名称…"
                spellcheck="false"
              />
            </div>
            <div v-if="addErr" class="add-err">{{ addErr }}</div>
            <div v-else-if="addPlaylists.length === 0" class="add-empty">
              还没有可用的播放列表，可在下方新建一个。
            </div>
            <div v-else-if="filteredAddPlaylists.length === 0" class="add-empty">
              没有匹配的播放列表，换个关键词试试。
            </div>
            <div v-else class="add-list">
              <button
              v-for="p in filteredAddPlaylists"
              :key="p.id"
              type="button"
              class="add-item"
              :class="{ added: p.exist }"
              :disabled="addBusyId === p.id"
              :title="p.exist ? '点击移出该播放列表' : '点击加入该播放列表'"
              @click="togglePlaylist(p)"
            >
              <span class="add-name">{{ session.nonPrivate ? '名称已隐藏' : plTitle(p) }}</span>
              <span v-if="p.exist" class="add-added">已加入</span>
              <span class="add-count">{{ p.worksCount }} 部</span>
            </button>
          </div>
          <div v-if="!addLoading" class="add-create">
            <template v-if="!showCreateInAdd">
              <button type="button" class="add-create-btn" @click="showCreateInAdd = true; addErr = ''">
                ＋ 新建播放列表
              </button>
            </template>
            <template v-else>
              <input
                v-model="createName"
                type="text"
                class="add-create-input"
                placeholder="输入新播放列表名称"
                maxlength="60"
                @keyup.enter="createAndAddPlaylist"
              />
              <button
                type="button"
                class="add-create-ok"
                :disabled="createBusy || !createName.trim()"
                @click="createAndAddPlaylist"
              >
                {{ createBusy ? '创建中…' : '创建并加入' }}
              </button>
              <button type="button" class="add-create-cancel" @click="showCreateInAdd = false; createName = ''">
                取消
              </button>
            </template>
          </div>
          </template>
        </div>
      </div>
    </Transition>

    <!-- 声优 → 歌单手动绑定 -->
    <Transition name="modal">
      <div v-if="showBind" class="add-mask" @click.self="showBind = false">
        <div class="add-dialog">
          <div class="add-head">
            <h3>绑定歌单 · {{ bindVa }}</h3>
            <button type="button" class="add-close" title="关闭" @click="showBind = false">
              <span v-html="ICONS.closeX"></span>
            </button>
          </div>
          <p class="bind-hint">自动匹配不到时，在这里把该声优手动绑定到对应歌单；绑定后即可一键加入。</p>
          <div v-if="addPlaylists.length === 0" class="add-empty">还没有可用的播放列表。</div>
          <div v-else class="add-list">
            <button
              v-for="p in addPlaylists"
              :key="p.id"
              type="button"
              class="add-item"
              :class="{ added: isVaBound(p, bindVa) }"
              :disabled="bindBusy === p.id"
              @click="toggleBind(p)"
            >
              <span class="add-name">{{ session.nonPrivate ? '名称已隐藏' : plTitle(p) }}</span>
              <span class="bind-state">{{ isVaBound(p, bindVa) ? '已绑定' : '绑定' }}</span>
            </button>
          </div>
          <div v-if="bindMsg" class="bind-msg">{{ bindMsg }}</div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.detail {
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

.scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 12px 28px 20px;
}

.hero {
  display: flex;
  gap: 26px;
  align-items: flex-start;
}
.poster {
  position: relative;
  width: 236px;
  height: 236px;
  flex: 0 0 236px;
  border-radius: var(--radius-lg);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: linear-gradient(150deg, #1d2a44, #0c1220);
  box-shadow: 0 20px 46px rgba(0, 0, 0, 0.45);
}
.poster img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.poster-fallback {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 84px;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.75);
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
  width: 30px;
  height: 30px;
  opacity: 0.8;
}

.hero-info {
  flex: 1;
  min-width: 0;
  padding-top: 2px;
}
.meta-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  font-size: 11.5px;
  color: var(--text-3);
}
.rj-tag {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 6px;
  font-size: 10.5px;
  letter-spacing: 0.4px;
  color: var(--accent-strong);
  background: rgba(138, 180, 255, 0.12);
  border: 1px solid rgba(138, 180, 255, 0.25);
}
.copyable {
  cursor: copy;
}
.copyable:hover {
  text-decoration: underline dotted rgba(138, 180, 255, 0.7);
  text-underline-offset: 3px;
}
.hero-info h1 {
  margin: 10px 0 0;
  font-size: 21px;
  font-weight: 650;
  line-height: 1.5;
  letter-spacing: 0.2px;
  color: var(--text);
  overflow-wrap: anywhere;
}
.hero-info h1.masked {
  color: var(--text-2);
  letter-spacing: 1px;
}
.circle-line {
  margin-top: 8px;
  font-size: 12.5px;
  color: var(--text-2);
}
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 12px;
}
.tag {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  font-size: 11px;
  color: var(--text-2);
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.tag.muted {
  color: var(--text-3);
  border-style: dashed;
}
.vas-line {
  margin-top: 10px;
  font-size: 11.5px;
  color: var(--text-3);
}
.vas-prefix {
  margin-right: 2px;
}
.va-items {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
}
.va-item {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.va-sep {
  margin: 0 3px;
  opacity: 0.6;
}
.va-copy {
  cursor: copy;
}
.va-copy:hover {
  color: var(--accent-strong);
  text-decoration: underline dotted rgba(138, 180, 255, 0.7);
  text-underline-offset: 3px;
}
.va-bind-btn {
  height: 16px;
  min-width: 16px;
  padding: 0 4px;
  border-radius: 4px;
  border: 1px solid rgba(138, 180, 255, 0.28);
  background: rgba(138, 180, 255, 0.08);
  color: var(--accent-strong);
  font-size: 10px;
  line-height: 1;
  cursor: pointer;
}
.va-bind-btn:hover {
  background: rgba(138, 180, 255, 0.2);
}
.va-bind-btn.bound {
  border-color: rgba(110, 231, 183, 0.45);
  background: rgba(110, 231, 183, 0.14);
  color: var(--ok);
}
.va-bind-btn.bound:hover {
  background: rgba(110, 231, 183, 0.24);
}
.va-help {
  margin-top: 14px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.025);
}
.va-help-title {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-2);
  margin-bottom: 8px;
}
.va-help-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 11px;
  line-height: 1.7;
  color: var(--text-3);
  margin-top: 5px;
}
.va-help-tag {
  flex: 0 0 auto;
  padding: 1px 7px;
  border-radius: 6px;
  font-size: 10px;
  line-height: 1.7;
}
.va-help-tag.auto {
  color: var(--ok);
  background: rgba(110, 231, 183, 0.12);
}
.va-help-tag.manual {
  color: var(--accent-strong);
  background: rgba(138, 180, 255, 0.12);
}
.va-help-tag.tip {
  color: var(--text-2);
  background: rgba(255, 255, 255, 0.06);
}
.va-playlists {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 12px;
}
.va-pl-label {
  font-size: 11px;
  color: var(--text-3);
  margin-right: 2px;
}
.va-pl-chip {
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid rgba(138, 180, 255, 0.32);
  background: rgba(138, 180, 255, 0.1);
  color: var(--accent-strong);
  font-size: 11px;
  cursor: pointer;
  transition: all 0.15s;
}
.va-pl-chip:hover:not(:disabled) {
  background: rgba(138, 180, 255, 0.2);
  border-color: rgba(138, 180, 255, 0.55);
}
.va-pl-chip.added {
  border-color: rgba(110, 231, 183, 0.4);
  background: rgba(110, 231, 183, 0.12);
  color: var(--ok);
}
.va-pl-chip.added:hover:not(:disabled) {
  background: rgba(110, 231, 183, 0.2);
}
.va-pl-chip:disabled {
  opacity: 0.5;
  cursor: default;
}
.va-pl-all {
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-2);
  font-size: 11px;
  cursor: pointer;
}
.va-pl-all:hover {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.28);
}
.related {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  margin-top: 14px;
}
.related-label {
  font-size: 11px;
  color: var(--text-3);
}
.related-chip {
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid rgba(138, 180, 255, 0.22);
  background: rgba(138, 180, 255, 0.08);
  color: var(--accent-strong);
  font-size: 10.5px;
  cursor: pointer;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.related-chip:hover {
  background: rgba(138, 180, 255, 0.18);
  border-color: rgba(138, 180, 255, 0.45);
}
.same-editions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 12px;
}
.same-ed-label {
  font-size: 11px;
  color: var(--text-3);
  margin-right: 2px;
}
.same-ed-chip {
  height: 28px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid rgba(110, 231, 183, 0.35);
  background: rgba(110, 231, 183, 0.09);
  color: var(--ok);
  font-size: 11.5px;
  cursor: pointer;
  transition: all 0.15s;
}
.same-ed-chip:hover {
  background: rgba(110, 231, 183, 0.18);
  border-color: rgba(110, 231, 183, 0.6);
}
.actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 18px;
}
.btn-play {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 20px;
  border: 0;
  border-radius: 12px;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 10px 24px rgba(138, 180, 255, 0.22);
  transition: background 0.15s, transform 0.15s;
}
.btn-play:hover:not(:disabled) {
  background: var(--accent-strong);
}
.btn-play:active:not(:disabled) {
  transform: scale(0.985);
}
.btn-play:disabled {
  opacity: 0.5;
  cursor: default;
  box-shadow: none;
}
.btn-fav {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 40px;
  padding: 0 16px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-2);
  font-size: 12.5px;
  cursor: pointer;
  transition: all 0.15s;
}
.btn-fav:hover:not(:disabled) {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.07);
}
.btn-fav.on {
  color: #ff9fb0;
  border-color: rgba(255, 143, 163, 0.45);
  background: rgba(255, 143, 163, 0.1);
}
.btn-fav:disabled {
  opacity: 0.55;
  cursor: default;
}
.btn-va-pl {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 40px;
  padding: 0 16px;
  border-radius: 12px;
  border: 1px solid rgba(110, 231, 183, 0.38);
  background: rgba(110, 231, 183, 0.1);
  color: var(--ok);
  font-size: 12.5px;
  cursor: pointer;
  transition: all 0.15s;
}
.btn-va-pl:hover {
  background: rgba(110, 231, 183, 0.18);
  border-color: rgba(110, 231, 183, 0.6);
}
.btn-va-pl.none {
  border-color: rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-3);
}
.btn-va-pl.none:hover {
  color: var(--text-2);
  background: rgba(255, 255, 255, 0.07);
  border-color: rgba(255, 255, 255, 0.22);
}
.btn-dlsite,
.btn-origin {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 40px;
  padding: 0 16px;
  border-radius: 12px;
  font-size: 12.5px;
  cursor: pointer;
  transition: all 0.15s;
}
.btn-origin {
  border: 1px solid rgba(138, 180, 255, 0.38);
  background: rgba(138, 180, 255, 0.1);
  color: var(--accent-strong);
}
.btn-origin:hover {
  background: rgba(138, 180, 255, 0.2);
  border-color: rgba(138, 180, 255, 0.6);
}
.btn-dlsite {
  border: 1px solid rgba(255, 122, 69, 0.38);
  background: rgba(255, 122, 69, 0.1);
  color: #ff9e6e;
}
.btn-dlsite:hover {
  background: rgba(255, 122, 69, 0.2);
  border-color: rgba(255, 122, 69, 0.6);
  color: #ffb08a;
}
.fav-msg {
  font-size: 11.5px;
  color: var(--text-3);
}
.btn-ico {
  display: inline-flex;
}
.mask-note {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 12px;
  font-size: 11px;
  color: var(--text-3);
}
.mask-note :deep(svg) {
  width: 13px;
  height: 13px;
}

.tracks-card {
  margin-top: 24px;
  border-radius: var(--radius-lg);
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.035);
  backdrop-filter: blur(22px);
  box-shadow: 0 18px 44px rgba(0, 0, 0, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.04);
  overflow: hidden;
}
.tracks-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  padding: 16px 18px 10px;
}
.tracks-title {
  display: flex;
  align-items: baseline;
  gap: 9px;
}
.tracks-title h2 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}
.tracks-count {
  font-size: 11px;
  color: var(--text-3);
}
.group-switch {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.group-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-2);
  font-size: 11px;
  cursor: pointer;
  transition: all 0.15s;
}
.group-chip em {
  font-style: normal;
  font-size: 10px;
  color: var(--text-3);
}
.group-chip:hover {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.18);
}
.group-chip.active {
  color: var(--accent-ink);
  background: var(--accent);
  border-color: transparent;
  font-weight: 600;
}
.group-chip.active em {
  color: rgba(11, 16, 25, 0.65);
}

.rows {
  padding: 2px 8px 10px;
}
.track-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 0 10px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--text-2);
  text-align: left;
  cursor: pointer;
  transition: background 0.12s, color 0.12s;
}
.track-row:hover {
  background: rgba(255, 255, 255, 0.05);
  color: var(--text);
}
.track-row.active {
  background: rgba(138, 180, 255, 0.1);
  color: var(--accent-strong);
}
.t-idx {
  width: 26px;
  flex: 0 0 26px;
  display: inline-grid;
  place-items: center;
  font-size: 11px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.track-row.active .t-idx {
  color: var(--accent-strong);
}
.tiny-ico {
  display: inline-flex;
}
.tiny-ico :deep(svg) {
  width: 12px;
  height: 12px;
}
.eq {
  display: inline-flex;
  align-items: flex-end;
  gap: 2px;
  height: 12px;
}
.eq i {
  width: 2px;
  border-radius: 2px;
  background: var(--accent-strong);
  animation: eq 0.8s ease-in-out infinite alternate;
}
.eq i:nth-child(1) {
  height: 5px;
}
.eq i:nth-child(2) {
  height: 11px;
  animation-delay: 0.15s;
}
.eq i:nth-child(3) {
  height: 7px;
  animation-delay: 0.3s;
}
@keyframes eq {
  from {
    transform: scaleY(0.4);
  }
  to {
    transform: scaleY(1);
  }
}
.t-title {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.t-title.masked {
  color: var(--text-3);
  letter-spacing: 0.5px;
}
.t-badge {
  flex: 0 0 auto;
  font-size: 9.5px;
  line-height: 1;
  padding: 3px 5px;
  border-radius: 5px;
  color: var(--accent-strong);
  border: 1px solid rgba(138, 180, 255, 0.25);
  background: rgba(138, 180, 255, 0.08);
}
.t-badge.video {
  color: #ff9e6e;
  border-color: rgba(255, 122, 69, 0.35);
  background: rgba(255, 122, 69, 0.1);
}
.t-badge.download {
  color: #ffcf8a;
  border-color: rgba(255, 190, 100, 0.35);
  background: rgba(255, 190, 100, 0.1);
}
.t-dur {
  flex: 0 0 auto;
  font-size: 11px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

.sk-row {
  height: 40px;
  margin: 4px 8px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.05);
  animation: pulse 1.4s ease-in-out infinite;
}
@keyframes pulse {
  0%,
  100% {
    opacity: 0.5;
  }
  50% {
    opacity: 1;
  }
}
.state {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
  padding: 36px 20px 44px;
}
.state-ico {
  color: var(--text-3);
}
.state-title {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text);
}
.state-msg {
  font-size: 12px;
  color: var(--text-3);
  max-width: 420px;
  line-height: 1.7;
}
.add-mask {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(4, 6, 10, 0.62);
  backdrop-filter: blur(6px);
}
.add-dialog {
  width: 380px;
  max-width: 100%;
  max-height: 70vh;
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  background: #11141b;
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: 0 28px 70px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.05);
  padding: 16px 16px 14px;
}
.add-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 4px 10px;
}
.add-head h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
}
.add-close {
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-2);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
}
.add-close:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text);
}
.add-empty {
  padding: 26px 12px;
  text-align: center;
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.7;
}
.add-err {
  margin: 4px 4px 8px;
  padding: 8px 11px;
  border-radius: 9px;
  border: 1px solid rgba(255, 120, 130, 0.22);
  background: rgba(255, 120, 130, 0.08);
  color: #ff9ea2;
  font-size: 12px;
}
.bind-hint {
  margin: 4px 4px 8px;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--text-3);
}
.bind-state {
  flex: 0 0 auto;
  font-size: 10.5px;
  color: var(--accent-strong);
}
.add-item.added .bind-state {
  color: var(--ok);
}
.bind-msg {
  margin: 8px 4px 2px;
  font-size: 11.5px;
  color: var(--text-2);
}
.add-search-wrap {
  padding: 2px 2px 8px;
}
.add-search {
  width: 100%;
  height: 34px;
  padding: 0 11px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text);
  font-size: 12.5px;
  outline: none;
  transition: border-color 0.15s;
}
.add-search::placeholder {
  color: var(--text-3);
}
.add-search:focus {
  border-color: rgba(138, 180, 255, 0.55);
}
.add-list {
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 2px;
}
.add-create {
  margin-top: 10px;
  padding: 10px 4px 2px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  align-items: center;
  gap: 6px;
}
.add-create-btn {
  width: 100%;
  min-height: 36px;
  border: 1px dashed rgba(138, 180, 255, 0.4);
  border-radius: 10px;
  background: rgba(138, 180, 255, 0.06);
  color: var(--accent-strong);
  font-size: 12.5px;
  cursor: pointer;
  transition: background 0.15s;
}
.add-create-btn:hover {
  background: rgba(138, 180, 255, 0.14);
}
.add-create-input {
  flex: 1;
  min-width: 0;
  height: 34px;
  padding: 0 10px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: rgba(255, 255, 255, 0.05);
  color: var(--text);
  font-size: 12.5px;
  outline: none;
}
.add-create-input:focus {
  border-color: var(--accent-strong);
}
.add-create-ok,
.add-create-cancel {
  flex: 0 0 auto;
  height: 34px;
  padding: 0 11px;
  border-radius: 9px;
  font-size: 12px;
  cursor: pointer;
}
.add-create-ok {
  border: 0;
  background: var(--accent);
  color: var(--accent-ink);
  font-weight: 600;
}
.add-create-ok:disabled {
  opacity: 0.5;
  cursor: default;
}
.add-create-cancel {
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: transparent;
  color: var(--text-2);
}
.add-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 40px;
  padding: 0 11px;
  border: 0;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.035);
  color: var(--text-2);
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.add-item:hover:not(:disabled) {
  background: rgba(138, 180, 255, 0.12);
  color: var(--text);
}
.add-item:disabled {
  opacity: 0.5;
  cursor: default;
}
.add-item.added {
  background: rgba(110, 231, 183, 0.12);
  color: var(--ok);
}
.add-item.added:hover:not(:disabled) {
  background: rgba(110, 231, 183, 0.2);
  color: var(--ok);
}
.add-name {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.add-added {
  flex: 0 0 auto;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 10px;
  line-height: 1.4;
  background: rgba(110, 231, 183, 0.16);
  color: var(--ok);
}
.add-count {
  flex: 0 0 auto;
  font-size: 10.5px;
  color: var(--text-3);
}
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.18s;
}
.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
.btn-retry {
  margin-top: 6px;
  height: 32px;
  padding: 0 16px;
  border: 0;
  border-radius: 10px;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
.btn-retry:hover {
  background: var(--accent-strong);
}

.fav-stars {
  display: inline-flex;
  align-items: center;
  gap: 1px;
}
.fav-star {
  width: 22px;
  height: 28px;
  border: 0;
  background: transparent;
  color: rgba(255, 255, 255, 0.2);
  font-size: 17px;
  cursor: pointer;
  padding: 0;
}
.fav-star.on {
  color: #ffbe64;
}
.fav-star:disabled {
  opacity: 0.5;
  cursor: default;
}
.track-dl-btn {
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid rgba(255, 190, 100, 0.35);
  background: rgba(255, 190, 100, 0.1);
  color: #ffd28a;
  font-size: 10.5px;
  cursor: pointer;
}
.track-dl-btn:disabled {
  opacity: 0.5;
}
.track-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 4px 18px 10px;
}
.track-tools input {
  height: 28px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text);
  font-size: 11.5px;
  outline: none;
  width: 170px;
}
.tt-group {
  display: inline-flex;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  overflow: hidden;
}
.tt-group button {
  height: 26px;
  padding: 0 9px;
  border: 0;
  background: transparent;
  color: var(--text-3);
  font-size: 10.5px;
  cursor: pointer;
}
.tt-group button.on {
  background: rgba(138, 180, 255, 0.18);
  color: var(--accent-strong);
  font-weight: 600;
}
.tt-sort {
  height: 28px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(12, 16, 25, 0.8);
  color: var(--text-2);
  font-size: 11px;
  padding: 0 6px;
  outline: none;
}
.tt-count {
  margin-left: auto;
  font-size: 10.5px;
  color: var(--text-3);
}
.tt-empty {
  padding: 24px 0;
  text-align: center;
  font-size: 12px;
  color: var(--text-3);
}
</style>
