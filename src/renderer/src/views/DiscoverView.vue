<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { HistoryItem, SubtitleFilter, WorkItem } from '../../../shared/types'
import { ICONS } from '../icons'
import { useSession } from '../composables/useSession'
import { useWorkSelection } from '../composables/useWorkSelection'
import { useResponsiveGridPageSize } from '../composables/useResponsiveGridPageSize'
import { defaultWorkFilter, useFilteredWorks, type WorkFilter } from '../composables/useWorkFilters'
import WorkCard from '../components/WorkCard.vue'
import SelectionBar from '../components/SelectionBar.vue'
import AppToast from '../components/AppToast.vue'
import NetworkErrorHint from '../components/NetworkErrorHint.vue'
import WorkFilterPanel from '../components/WorkFilterPanel.vue'
import PlaylistPickerModal from '../components/PlaylistPickerModal.vue'
import { usePlaylistMeta } from '../composables/usePlaylistMeta'
import { hostEpoch, onHostChanged } from '../composables/useHostChange'

const emit = defineEmits<{
  (e: 'navigate', key: string): void
  (e: 'open', work: WorkItem): void
}>()
const { state } = useSession()

const sorts = [
  { key: 'release', label: '最新上架', section: '最新作品', dir: 'desc' },
  { key: 'dl_count', label: '人气最高', section: '人气最高', dir: 'desc' },
  { key: 'rate_average_2dp', label: '评分最高', section: '评分最高', dir: 'desc' },
  { key: 'create_date', label: '最近收录', section: '最近收录', dir: 'desc' },
  { key: 'price', label: '价格', section: '价格', dir: 'asc' },
  { key: 'nsfw', label: '全年龄优先', section: '全年龄优先', dir: 'asc' },
  { key: 'review_count', label: '评论最多', section: '评论最多', dir: 'desc' },
  { key: 'random', label: '随机漫游', section: '随机漫游', dir: 'desc' }
] as const

const subtitleFilters: { key: SubtitleFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'yes', label: '带字幕' },
  { key: 'no', label: '不带字幕' }
]

type SortKey = (typeof sorts)[number]['key']

/** 记住「全部」页的排序、字幕筛选与页码，重启 / 切回该标签时恢复到原页码 */
const DISCOVER_STORAGE_KEY = 'happiear:discoverState'

interface SavedDiscoverState {
  sort: SortKey
  dir: 'asc' | 'desc'
  subtitle: SubtitleFilter
  page: number
}

function loadDiscoverState(): SavedDiscoverState {
  const fallback: SavedDiscoverState = { sort: 'release', dir: 'desc', subtitle: 'all', page: 1 }
  let d: Partial<SavedDiscoverState> | null = null
  try {
    const fromMain = window.api.ui.getState<Partial<SavedDiscoverState>>('discover')
    if (fromMain && typeof fromMain === 'object') d = fromMain
  } catch {
    d = null
  }
  if (!d) {
    try {
      const raw = localStorage.getItem(DISCOVER_STORAGE_KEY)
      if (raw) d = JSON.parse(raw) as Partial<SavedDiscoverState>
    } catch {
      d = null
    }
  }
  if (!d) return fallback
  const sort = sorts.some((s) => s.key === d!.sort) ? (d!.sort as SortKey) : 'release'
  const dir: 'asc' | 'desc' = d!.dir === 'asc' || d!.dir === 'desc' ? d!.dir : 'desc'
  const subtitle: SubtitleFilter = d!.subtitle === 'yes' || d!.subtitle === 'no' ? d!.subtitle : 'all'
  const p = Math.floor(Number(d!.page))
  return { sort, dir, subtitle, page: Number.isFinite(p) && p >= 1 ? p : 1 }
}

const savedDiscover = loadDiscoverState()
const activeSort = ref<SortKey>(savedDiscover.sort)
const activeDir = ref<'asc' | 'desc'>(savedDiscover.dir)
const activeSubtitle = ref<SubtitleFilter>(savedDiscover.subtitle)
const { playlists: allPlaylists, ensureLoaded, badgeIds, namesForWork } = usePlaylistMeta()
const pickerOpen = ref(false)
const works = ref<WorkItem[]>([])
const workFilter = ref<WorkFilter>(defaultWorkFilter())
const { list: displayedWorks } = useFilteredWorks(works, workFilter)
const total = ref(0)
const loading = ref(false)
const page = ref(savedDiscover.page)
const jumpPage = ref('')
const scrollEl = ref<HTMLElement | null>(null)
const error = ref('')
/** 每页数量跟随窗口宽高自适应：列数 × 一屏可放行数 */
const { pageSize } = useResponsiveGridPageSize(scrollEl, {
  minCardWidth: 168,
  gap: 18,
  cardInfoHeight: 108,
  headerOffset: 170,
  min: 1,
  max: 48,
  minRows: 2
})
const toastText = ref('')
let toastTimer: ReturnType<typeof setTimeout> | undefined

const {
  selectMode,
  selectedIds,
  busy: selBusy,
  progress: selProgress,
  isSelected,
  toggle: toggleSelect,
  clear: clearSelection,
  allSelected,
  toggleSelectAll,
  exit: exitSelect,
  toggleMode,
  addToFavorites,
  batchPlaylist
} = useWorkSelection()

function showToast(msg: string): void {
  toastText.value = msg
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastText.value = ''
  }, 2600)
}

const sectionTitle = computed(() => {
  const base = sorts.find((s) => s.key === activeSort.value)?.section ?? '最新作品'
  if (activeSort.value === 'random') return base
  const arrow = activeDir.value === 'asc' ? '↑' : '↓'
  if (['price', 'nsfw'].includes(activeSort.value)) {
    return activeDir.value === 'asc' && activeSort.value === 'price'
      ? '价格从低到高'
      : activeDir.value === 'desc' && activeSort.value === 'price'
        ? '价格从高到低'
        : activeDir.value === 'asc'
          ? '全年龄优先'
          : '成人向优先'
  }
  return `${base} ${arrow}`
})

/** 首页「继续聆听」：最近播放过的 6 部作品 */
const recent = ref<HistoryItem[]>([])

async function loadRecent(): Promise<void> {
  try {
    const res = await window.api.history.list()
    // 历史按音轨记录，首页「继续聆听」按作品去重后取最近 6 部
    const seen = new Set<string>()
    const list: HistoryItem[] = []
    for (const it of res.data ?? []) {
      const id = it.work?.id || ''
      if (!id || seen.has(id)) continue
      seen.add(id)
      list.push(it)
      if (list.length >= 6) break
    }
    recent.value = list
  } catch {
    recent.value = []
  }
}

function onHistoryChanged(): void {
  void loadRecent()
}

function fmtRecent(ts: number): string {
  const d = new Date(ts)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

const activeSubtitleLabel = computed(
  () => subtitleFilters.find((f) => f.key === activeSubtitle.value)?.label ?? '全部'
)

/** 总页数 */
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))

/** 页码条：页数很多时只展示首页、末页与当前页附近，其余用省略号 */
const pageItems = computed<(number | '...')[]>(() => {
  const max = pageCount.value
  const cur = page.value
  if (max <= 7) return Array.from({ length: max }, (_, i) => i + 1)
  if (cur <= 4) {
    return [1, 2, 3, 4, 5, '...', max]
  }
  if (cur >= max - 3) {
    return [1, '...', max - 4, max - 3, max - 2, max - 1, max]
  }
  return [1, '...', cur - 1, cur, cur + 1, '...', max]
})

const dateText = computed(() => {
  const now = new Date()
  const week = '日一二三四五六'[now.getDay()]
  return `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 · 周${week}`
})

const totalText = computed(() =>
  total.value > 0
    ? `共 ${total.value.toLocaleString('zh-CN')} 部 · 第 ${page.value.toLocaleString('zh-CN')} / ${pageCount.value.toLocaleString('zh-CN')} 页`
    : ''
)

async function load(): Promise<void> {
  await loadPage(1)
}

function persistDiscover(): void {
  const payload: SavedDiscoverState = {
    sort: activeSort.value,
    dir: activeDir.value,
    subtitle: activeSubtitle.value,
    page: page.value
  }
  try {
    window.api.ui.setState('discover', payload)
  } catch {
    // 存储失败不影响使用
  }
  try {
    localStorage.setItem(DISCOVER_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // 存储失败不影响使用
  }
}

async function loadPage(target: number): Promise<void> {
  if (loading.value) return
  const startEpoch = hostEpoch()
  const usedPageSize = pageSize.value
  const requested = Math.max(1, Math.floor(Number(target)) || 1)
  loading.value = true
  error.value = ''
  clearSelection()
  if (scrollEl.value) scrollEl.value.scrollTop = 0
  await ensureLoaded()
  if (startEpoch !== hostEpoch()) return
  try {
    let current = requested
    let res = await window.api.works.list({
      page: current,
      pageSize: pageSize.value,
      order: activeSort.value,
      sort: activeDir.value,
      subtitleFilter: activeSubtitle.value,
      withPlaylists: badgeIds.value
    })
    if (startEpoch !== hostEpoch()) return
    // 页码超出范围（筛选变化等）时自动回到最后一页
    if (res.ok && res.data && res.data.works.length === 0 && res.data.totalCount > 0 && current > 1) {
      const last = Math.max(1, Math.ceil(res.data.totalCount / pageSize.value))
      if (last !== current) {
        current = last
        res = await window.api.works.list({
          page: current,
          pageSize: pageSize.value,
          order: activeSort.value,
          sort: activeDir.value,
          subtitleFilter: activeSubtitle.value,
          withPlaylists: badgeIds.value
        })
        if (startEpoch !== hostEpoch()) return
      }
    }
    if (res.ok && res.data) {
      works.value = res.data.works
      total.value = res.data.totalCount
      page.value = res.data.page || current
      persistDiscover()
    } else {
      works.value = []
      total.value = 0
      error.value = res.message || '加载失败'
    }
  } catch (e) {
    if (startEpoch !== hostEpoch()) return
    works.value = []
    total.value = 0
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
    initialLoaded = true
    // 首次加载期间窗口最大化动画会让 pageSize 变化，此时必须按最终页大小补载一次
    if (usedPageSize !== pageSize.value) scheduleResizeReload(true)
    // 加载途中切换了域名：旧响应已丢弃，按当前页码在新域名下重新加载
    if (pendingHostReload) {
      pendingHostReload = false
      void loadPage(page.value)
    }
  }
}

/** 刷新当前所在页（不跳回第 1 页） */
function reload(): void {
  if (loading.value) return
  void loadPage(page.value)
}

function goPage(target: number): void {
  if (loading.value) return
  const next = Math.min(Math.max(1, Math.floor(target)), pageCount.value)
  if (next === page.value) return
  void loadPage(next)
}

function submitJump(): void {
  const raw = jumpPage.value.trim()
  if (!raw || loading.value) return
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 1) {
    showToast('请输入有效的页码')
    return
  }
  jumpPage.value = ''
  goPage(n)
}

function selectSort(key: SortKey): void {
  if (activeSort.value === key) return
  activeSort.value = key
  const def = sorts.find((s) => s.key === key)
  activeDir.value = def && def.dir === 'asc' ? 'asc' : 'desc'
  void load()
}

function toggleDir(): void {
  if (activeSort.value === 'random') return
  activeDir.value = activeDir.value === 'asc' ? 'desc' : 'asc'
  void load()
}

async function confirmBatchPlaylist(ids: string[]): Promise<void> {
  if (selBusy.value) return
  const res = await batchPlaylist(ids, works.value, true)
  pickerOpen.value = false
  showToast(res.message)
  if (res.ok) await loadPage(page.value)
}

function selectSubtitle(key: SubtitleFilter): void {
  if (activeSubtitle.value === key) return
  activeSubtitle.value = key
  void load()
}

async function confirmFavorite(): Promise<void> {
  if (selBusy.value) return
  const res = await addToFavorites(works.value)
  showToast(res.message)
}

/** 首次加载完成前忽略测量初始化引起的每页数量变化，避免重复请求 */
let initialLoaded = false

/** 窗口大小变化导致每页数量变化时，防抖后按新的页大小重载当前页，自动铺满 */
let resizeReloadTimer: ReturnType<typeof setTimeout> | undefined
function scheduleResizeReload(force = false): void {
  if (!initialLoaded && !force) return
  if (resizeReloadTimer) clearTimeout(resizeReloadTimer)
  resizeReloadTimer = setTimeout(() => {
    if (loading.value) {
      scheduleResizeReload()
      return
    }
    void loadPage(page.value)
  }, 280)
}
watch(pageSize, () => scheduleResizeReload())
let pendingHostReload = false
let stopHostChanged: (() => void) | null = null
/** 切换域名后按当前页码 / 排序 / 筛选原地刷新，不回到第 1 页 */
function onHostChangeReload(): void {
  clearSelection()
  void ensureLoaded(true)
  if (loading.value) {
    pendingHostReload = true
    return
  }
  void loadPage(page.value)
}

onMounted(() => {
  void loadPage(savedDiscover.page)
  void loadRecent()
  window.addEventListener('happiear:history-changed', onHistoryChanged)
  stopHostChanged = onHostChanged(onHostChangeReload)
})
onBeforeUnmount(() => {
  window.removeEventListener('happiear:history-changed', onHistoryChanged)
  stopHostChanged?.()
  stopHostChanged = null
  if (resizeReloadTimer) clearTimeout(resizeReloadTimer)
})
</script>

<template>
  <div class="discover">
    <!-- 顶栏 -->
    <div class="topbar">
      <button type="button" class="search" title="搜索" @click="emit('navigate', 'search')">
        <span v-html="ICONS.search"></span>
        <span class="ph">搜索作品、RJ 号或标签…</span>
        <span class="kbd">Ctrl K</span>
      </button>
      <div class="top-right">
        <span class="chip-ghost">
          <i :class="{ off: !state.loggedIn }"></i>
          {{ state.loggedIn ? '已登录' : '未登录' }}
        </span>
        <button
          type="button"
          class="multi-btn"
          :class="{ active: selectMode }"
          :title="selectMode ? '退出多选收藏' : '多选作品，批量加入我的收藏'"
          @click="toggleMode"
        >
          <span v-html="ICONS.heart"></span>
          {{ selectMode ? '退出多选' : '多选收藏' }}
        </button>
        <button type="button" class="icon-btn" title="刷新" :disabled="loading" @click="reload">
          <span v-html="ICONS.refresh"></span>
        </button>
      </div>
    </div>

    <!-- 可滚动内容 -->
    <div ref="scrollEl" class="scroll">
      <div class="page-head">
        <div>
          <h1>全部</h1>
          <p>今天想听点什么？</p>
        </div>
        <div class="date-hint">{{ dateText }}</div>
      </div>

      <div v-if="recent.length" class="recent">
        <div class="recent-head">
          <span class="recent-label">继续聆听</span>
          <button type="button" class="recent-all" @click="emit('navigate', 'history')">
            全部历史
          </button>
        </div>
        <div class="recent-row">
          <button
            v-for="item in recent"
            :key="item.work.id + '-' + item.playedAt"
            type="button"
            class="recent-item"
            :title="state.nonPrivate ? '名称已隐藏' : item.work.title"
            @click="emit('open', item.work)"
          >
            <span class="recent-cover" :class="{ masked: state.nonPrivate }">
              <img
                v-if="!state.nonPrivate && item.work.cover"
                :src="item.work.cover"
                alt=""
                referrerpolicy="no-referrer"
              />
              <span v-else v-html="ICONS.eyeOff"></span>
            </span>
            <span class="recent-name">
              {{ state.nonPrivate ? '名称已隐藏' : item.work.title }}
            </span>
            <span class="recent-time">{{ fmtRecent(item.playedAt) }}</span>
          </button>
        </div>
      </div>

      <div class="chips">
        <button
          v-for="s in sorts"
          :key="s.key"
          type="button"
          class="chip"
          :class="{ active: activeSort === s.key }"
          @click="selectSort(s.key)"
        >
          {{ s.label }}
        </button>
        <button
          v-if="activeSort !== 'random'"
          type="button"
          class="chip dir-chip"
          :title="activeDir === 'asc' ? '当前升序，点击切换降序' : '当前降序，点击切换升序'"
          @click="toggleDir"
        >
          {{ activeDir === 'asc' ? '↑ 升序' : '↓ 降序' }}
        </button>
        <span class="chips-divider"></span>
        <span class="chips-prefix">字幕</span>
        <button
          v-for="f in subtitleFilters"
          :key="f.key"
          type="button"
          class="chip sub-chip"
          :class="{ active: activeSubtitle === f.key }"
          @click="selectSubtitle(f.key)"
        >
          {{ f.label }}
        </button>
      </div>

      <div class="filter-row">
        <WorkFilterPanel
          v-model="workFilter"
          :total="works.length"
          :shown="displayedWorks.length"
        />
      </div>

      <div class="section-head">
        <h2>
          {{ sectionTitle }}
          <span v-if="activeSubtitle !== 'all'" class="filter-tag">{{ activeSubtitleLabel }}</span>
        </h2>
        <span class="total">{{ totalText }}</span>
      </div>

      <SelectionBar
        v-if="selectMode && displayedWorks.length > 0"
        :count="selectedIds.length"
        :total="displayedWorks.length"
        :all-selected="allSelected(displayedWorks)"
        :busy="selBusy"
        :progress-done="selProgress.done"
        :progress-total="selProgress.total"
        extra-label="加入歌单…"
        @toggle-all="toggleSelectAll(displayedWorks)"
        @clear="clearSelection"
        @confirm="confirmFavorite"
        @extra="pickerOpen = true"
        @exit="exitSelect"
      />

      <!-- 加载中 -->
      <div v-if="loading" class="grid" aria-hidden="true">
        <div v-for="i in pageSize" :key="i" class="card skeleton">
          <div class="cover sk-cover"></div>
          <div class="sk-line w1"></div>
          <div class="sk-line w2"></div>
        </div>
      </div>

      <!-- 错误 -->
      <div v-else-if="error" class="state">
        <span class="state-ico" v-html="ICONS.alert"></span>
        <div class="state-title">加载失败</div>
        <div class="state-msg">{{ error }}</div>
        <NetworkErrorHint />
        <div class="state-actions">
          <button type="button" class="btn-primary" @click="reload">重试</button>
          <button
            v-if="!state.loggedIn"
            type="button"
            class="btn-ghost"
            @click="emit('navigate', 'settings')"
          >
            前往设置登录
          </button>
        </div>
      </div>

      <!-- 空 -->
      <div v-else-if="displayedWorks.length === 0" class="state">
        <span class="state-ico" v-html="ICONS.alert"></span>
        <div class="state-title">暂时没有作品</div>
        <div class="state-msg">换个分类看看，或稍后刷新重试。</div>
      </div>

      <!-- 作品网格 -->
      <template v-else>
        <div class="grid">
        <WorkCard
          v-for="w in displayedWorks"
          :key="w.id || w.rj || w.title"
          :work="w"
          :playlist-names="namesForWork(w)"
          :selectable="selectMode"
          :selected="selectMode && isSelected(w)"
          @open="emit('open', $event)"
          @select="toggleSelect"
        />
        </div>

        <!-- 页码分页 -->
        <div v-if="pageCount > 1" class="pager">
          <button
            type="button"
            class="pager-btn"
            :disabled="loading || page <= 1"
            @click="goPage(page - 1)"
          >
            上一页
          </button>
          <div class="pager-nums">
            <template v-for="(item, idx) in pageItems" :key="item === '...' ? `dots-${idx}` : item">
              <span v-if="item === '...'" class="pager-dots">…</span>
              <button
                v-else
                type="button"
                class="pager-num"
                :class="{ active: item === page }"
                :disabled="loading"
                :aria-current="item === page ? 'page' : undefined"
                @click="goPage(Number(item))"
              >
                {{ item }}
              </button>
            </template>
          </div>
          <button
            type="button"
            class="pager-btn"
            :disabled="loading || page >= pageCount"
            @click="goPage(page + 1)"
          >
            下一页
          </button>
          <div class="pager-jump">
            <span>跳至</span>
            <input
              v-model="jumpPage"
              type="text"
              inputmode="numeric"
              placeholder="页码"
              aria-label="跳转页码"
              spellcheck="false"
              @keyup.enter="submitJump"
            />
            <span>页</span>
            <button
              type="button"
              class="pager-go"
              :disabled="loading || !jumpPage.trim()"
              @click="submitJump"
            >
              跳转
            </button>
          </div>
        </div>
        <div v-if="pageCount > 1" class="pager-foot">
          第 {{ page.toLocaleString('zh-CN') }} / {{ pageCount.toLocaleString('zh-CN') }} 页 · 每页
          {{ pageSize }} 部
        </div>
      </template>
    </div>
    <AppToast :text="toastText" />
    <PlaylistPickerModal
      :open="pickerOpen"
      title="把所选作品加入歌单"
      :playlists="allPlaylists"
      :busy="selBusy"
      confirm-label="加入所选歌单"
      @close="pickerOpen = false"
      @confirm="confirmBatchPlaylist"
    />
  </div>
</template>

<style scoped>
.discover {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.topbar {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 16px 28px 8px;
}
.search {
  flex: 0 1 430px;
  display: flex;
  align-items: center;
  gap: 9px;
  height: 38px;
  padding: 0 14px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.07);
  color: var(--text-3);
  font-size: 12.5px;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}
.search:hover {
  border-color: rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.07);
}
.search .kbd {
  margin-left: auto;
  font-size: 10px;
  padding: 2px 6px;
  border-radius: 5px;
  border: 1px solid rgba(255, 255, 255, 0.1);
}
.top-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
}
.chip-ghost {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  font-size: 11px;
  color: var(--text-2);
  border: 1px solid rgba(255, 255, 255, 0.07);
  background: rgba(255, 255, 255, 0.03);
}
.chip-ghost i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ok);
  box-shadow: 0 0 8px rgba(110, 231, 183, 0.8);
}
.chip-ghost i.off {
  background: var(--text-3);
  box-shadow: none;
}
.icon-btn {
  width: 32px;
  height: 32px;
  border-radius: 10px;
  border: 0;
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
.icon-btn:disabled {
  opacity: 0.5;
  cursor: default;
}
.icon-btn :deep(svg) {
  width: 16px;
  height: 16px;
}

.scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 14px 28px 18px;
}

.page-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  margin-top: 6px;
}
.page-head h1 {
  margin: 0;
  font-size: 26px;
  font-weight: 650;
  letter-spacing: 0.3px;
}
.page-head p {
  margin: 6px 0 0;
  font-size: 12.5px;
  color: var(--text-3);
}
.date-hint {
  font-size: 11.5px;
  color: var(--text-3);
}

.recent {
  margin-top: 10px;
}
.recent-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.recent-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
}
.recent-all {
  border: 0;
  padding: 0;
  background: transparent;
  color: var(--text-3);
  font-size: 10.5px;
  cursor: pointer;
}
.recent-all:hover {
  color: var(--accent-strong);
}
.recent-row {
  display: flex;
  gap: 10px;
  margin-top: 8px;
  padding-bottom: 4px;
  overflow-x: auto;
  scrollbar-width: none;
}
.recent-row::-webkit-scrollbar {
  display: none;
}
.recent-item {
  flex: 0 0 96px;
  width: 96px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-2);
  text-align: left;
  cursor: pointer;
}
.recent-cover {
  width: 96px;
  height: 96px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: linear-gradient(150deg, #17233b, #0c1220);
  color: var(--text-3);
}
.recent-cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.recent-cover.masked {
  border-style: dashed;
  background: rgba(255, 255, 255, 0.04);
}
.recent-cover :deep(svg) {
  width: 20px;
  height: 20px;
}
.recent-name {
  display: block;
  margin-top: 6px;
  font-size: 10.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.recent-time {
  display: block;
  margin-top: 2px;
  font-size: 9.5px;
  color: var(--text-3);
}

.chips {
  display: flex;
  gap: 8px;
  margin-top: 18px;
  flex-wrap: wrap;
}
.chip {
  height: 30px;
  padding: 0 14px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  font-size: 12px;
  color: var(--text-2);
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(255, 255, 255, 0.07);
  cursor: pointer;
  transition: all 0.15s;
}
.chip:hover {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.16);
}
.chip.active {
  background: var(--accent);
  color: var(--accent-ink);
  border-color: transparent;
  font-weight: 600;
}

.section-head {
  margin: 24px 0 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.section-head h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.2px;
}
.section-head .total {
  font-size: 11.5px;
  color: var(--text-3);
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
  gap: 18px;
}

.card {
  min-width: 0;
  cursor: pointer;
}
.cover {
  position: relative;
  aspect-ratio: 1 / 1;
  border-radius: var(--radius-md);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: linear-gradient(150deg, #17233b, #0c1220);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.35);
  transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 0.22s, border-color 0.22s;
}
.card:hover .cover {
  transform: translateY(-4px);
  box-shadow: 0 18px 38px rgba(0, 0, 0, 0.5);
  border-color: rgba(255, 255, 255, 0.16);
}
.cover img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.card:hover .cover img {
  transform: scale(1.05);
}
.cover::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0) 55%, rgba(0, 0, 0, 0.45) 100%);
}
.fallback {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 72px;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.78);
}
.rj {
  position: absolute;
  z-index: 2;
  top: 9px;
  left: 9px;
  font-size: 10px;
  letter-spacing: 0.4px;
  color: rgba(255, 255, 255, 0.88);
  padding: 3px 7px;
  border-radius: 6px;
  background: rgba(8, 10, 16, 0.5);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, 0.1);
}
.subs {
  position: absolute;
  z-index: 2;
  bottom: 10px;
  left: 10px;
  font-size: 10px;
  line-height: 1;
  padding: 4px 6px;
  border-radius: 6px;
  color: #d7e6ff;
  background: rgba(10, 14, 24, 0.55);
  border: 1px solid rgba(138, 180, 255, 0.3);
  backdrop-filter: blur(8px);
}
.play {
  position: absolute;
  z-index: 2;
  right: 10px;
  bottom: 10px;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: rgba(237, 241, 247, 0.95);
  color: #0b1019;
  display: grid;
  place-items: center;
  opacity: 0;
  transform: translateY(6px) scale(0.9);
  transition: all 0.2s ease;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.4);
}
.card:hover .play {
  opacity: 1;
  transform: translateY(0) scale(1);
}
.cover.masked {
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.05), rgba(255, 255, 255, 0.02));
  border-style: dashed;
  border-color: rgba(255, 255, 255, 0.13);
  box-shadow: none;
}
.cover.masked::after {
  display: none;
}
.masked-tile {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  color: var(--text-3);
  pointer-events: none;
}
.masked-tile em {
  font-style: normal;
  font-size: 11px;
  letter-spacing: 0.4px;
}
.masked-tile :deep(svg) {
  width: 24px;
  height: 24px;
  opacity: 0.8;
}
.card:hover .cover.masked {
  transform: none;
  box-shadow: none;
  border-color: rgba(255, 255, 255, 0.13);
}
.card-title.masked {
  color: var(--text-3);
  letter-spacing: 0.6px;
  font-weight: 400;
}
.card-sub .masked-text {
  color: var(--text-3);
  letter-spacing: 0.4px;
}
.card-vas {
  margin-top: 5px;
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 11px;
  color: var(--text-2);
}
.card-vas .vas-label {
  flex: 0 0 auto;
  font-size: 9.5px;
  line-height: 1;
  padding: 2.5px 5px;
  border-radius: 4px;
  color: var(--accent-strong);
  background: rgba(138, 180, 255, 0.12);
  border: 1px solid rgba(138, 180, 255, 0.24);
  letter-spacing: 0.3px;
}
.card-vas .ellipsis {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.card-vas .masked-text {
  color: var(--text-3);
  letter-spacing: 0.4px;
}
.card-date {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 5px;
  font-size: 10.5px;
  line-height: 1.3;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.2px;
  white-space: nowrap;
}
.card-date::before {
  content: "";
  width: 5px;
  height: 5px;
  flex: 0 0 5px;
  border-radius: 50%;
  background: rgba(138, 180, 255, 0.65);
}
.card-date.masked {
  letter-spacing: 0.4px;
}
.card-date.masked::before {
  background: rgba(255, 255, 255, 0.18);
}

.card-info {
  padding: 9px 2px 0;
}
.card-title {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.card-sub {
  margin-top: 5px;
  font-size: 11px;
  color: var(--text-3);
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.card-sub .ellipsis {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.card-sub .sep {
  flex: 0 0 auto;
  opacity: 0.5;
}

/* 骨架屏 */
.skeleton {
  cursor: default;
}
.sk-cover {
  box-shadow: none;
  border-color: rgba(255, 255, 255, 0.05);
  animation: pulse 1.4s ease-in-out infinite;
}
.sk-line {
  height: 10px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.06);
  margin-top: 10px;
  animation: pulse 1.4s ease-in-out infinite;
}
.sk-line.w1 {
  width: 86%;
}
.sk-line.w2 {
  width: 52%;
  margin-top: 8px;
}
@keyframes pulse {
  0%,
  100% {
    opacity: 0.55;
  }
  50% {
    opacity: 1;
  }
}

/* 状态面板 */
.state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 64px 20px;
  gap: 8px;
}
.state-ico {
  color: var(--text-3);
  margin-bottom: 4px;
}
.state-ico :deep(svg) {
  width: 28px;
  height: 28px;
}
.state-title {
  font-size: 14px;
  font-weight: 500;
  color: var(--text);
}
.state-msg {
  font-size: 12px;
  color: var(--text-3);
  max-width: 420px;
  line-height: 1.7;
}
.state-actions {
  display: flex;
  gap: 10px;
  margin-top: 10px;
}
.btn-primary,
.btn-ghost {
  height: 34px;
  padding: 0 16px;
  border-radius: 10px;
  font-size: 12.5px;
  cursor: pointer;
  transition: all 0.15s;
}
.btn-primary {
  border: 0;
  background: var(--accent);
  color: var(--accent-ink);
  font-weight: 600;
}
.btn-primary:hover {
  background: var(--accent-strong);
}
.btn-ghost {
  background: transparent;
  color: var(--text-2);
  border: 1px solid rgba(255, 255, 255, 0.12);
}
.btn-ghost:hover {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.2);
}

/* 多选收藏 */
.multi-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.035);
  color: var(--text-2);
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s;
}
.multi-btn:hover {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.07);
}
.multi-btn.active {
  color: var(--accent-strong);
  border-color: rgba(138, 180, 255, 0.45);
  background: rgba(138, 180, 255, 0.14);
}
.multi-btn :deep(svg) {
  width: 13px;
  height: 13px;
}
.chips-divider {
  width: 1px;
  height: 18px;
  align-self: center;
  margin: 0 2px;
  background: rgba(255, 255, 255, 0.11);
}
.chips-prefix {
  align-self: center;
  font-size: 11px;
  color: var(--text-3);
}
.sub-chip {
  height: 28px;
  padding: 0 11px;
  font-size: 11.5px;
}
.sub-chip.active {
  background: rgba(138, 180, 255, 0.18);
  color: var(--accent-strong);
  border-color: rgba(138, 180, 255, 0.5);
  box-shadow: inset 0 0 0 1px rgba(138, 180, 255, 0.12);
}
.filter-tag {
  margin-left: 7px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 500;
  vertical-align: 2px;
  color: var(--accent-strong);
  background: rgba(138, 180, 255, 0.12);
  border: 1px solid rgba(138, 180, 255, 0.25);
}
.card.selected .cover {
  border-color: rgba(138, 180, 255, 0.8);
  box-shadow: 0 0 0 2px rgba(138, 180, 255, 0.35), 0 16px 34px rgba(0, 0, 0, 0.45);
}
.card.selected .card-title {
  color: var(--accent-strong);
}
.select-box {
  position: absolute;
  z-index: 4;
  top: 9px;
  right: 9px;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.55);
  background: rgba(8, 10, 16, 0.55);
  color: #fff;
  display: inline-grid;
  place-items: center;
  padding: 0;
  cursor: pointer;
  backdrop-filter: blur(8px);
  transition: all 0.15s;
}
.select-box:hover {
  border-color: #fff;
  background: rgba(8, 10, 16, 0.75);
}
.select-box.on {
  border-color: transparent;
  background: var(--accent);
  color: var(--accent-ink);
  box-shadow: 0 0 0 2px rgba(138, 180, 255, 0.3);
}
.select-box :deep(svg) {
  width: 14px;
  height: 14px;
  stroke-width: 2.4;
}

/* 页码分页 */
.pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  flex-wrap: wrap;
  padding: 28px 0 8px;
}
.pager-btn {
  height: 32px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-2);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s;
}
.pager-btn:hover:not(:disabled) {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.07);
}
.pager-btn:disabled {
  opacity: 0.35;
  cursor: default;
}
.pager-nums {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  justify-content: center;
}
.pager-num {
  min-width: 32px;
  height: 32px;
  padding: 0 8px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.035);
  color: var(--text-2);
  font-size: 12px;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
  transition: all 0.15s;
}
.pager-num:hover:not(:disabled) {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.07);
}
.pager-num.active {
  background: var(--accent);
  color: var(--accent-ink);
  border-color: transparent;
  font-weight: 650;
}
.pager-num:disabled {
  cursor: default;
}
.pager-dots {
  color: var(--text-3);
  font-size: 12px;
  padding: 0 2px;
  user-select: none;
}
.pager-jump {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-left: 6px;
  font-size: 11.5px;
  color: var(--text-3);
  white-space: nowrap;
}
.pager-jump input {
  width: 58px;
  height: 30px;
  padding: 0 8px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text);
  font-size: 12px;
  outline: none;
  text-align: center;
  transition: border-color 0.15s;
}
.pager-jump input:focus {
  border-color: rgba(138, 180, 255, 0.5);
}
.pager-jump input::placeholder {
  color: var(--text-3);
}
.pager-go {
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid rgba(138, 180, 255, 0.3);
  background: rgba(138, 180, 255, 0.1);
  color: var(--accent-strong);
  font-size: 11.5px;
  cursor: pointer;
  transition: all 0.15s;
}
.pager-go:hover:not(:disabled) {
  background: rgba(138, 180, 255, 0.18);
  border-color: rgba(138, 180, 255, 0.5);
}
.pager-go:disabled {
  opacity: 0.45;
  cursor: default;
}
.pager-foot {
  text-align: center;
  padding: 2px 0 10px;
  font-size: 11.5px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.filter-row {
  margin-top: 10px;
  display: flex;
  justify-content: flex-end;
}
</style>
