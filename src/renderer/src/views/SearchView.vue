<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { SubtitleFilter, WorkItem } from '../../../shared/types'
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

const props = defineProps<{ initialQuery?: string }>()
const emit = defineEmits<{
  (e: 'open', work: WorkItem): void
  (e: 'query', value: string): void
}>()
const { state: session } = useSession()

const sorts = [
  { key: 'release', label: '最新上架', dir: 'desc' },
  { key: 'dl_count', label: '人气最高', dir: 'desc' },
  { key: 'rate_average_2dp', label: '评分最高', dir: 'desc' },
  { key: 'create_date', label: '最近收录', dir: 'desc' },
  { key: 'price', label: '价格', dir: 'asc' },
  { key: 'nsfw', label: '全年龄优先', dir: 'asc' },
  { key: 'review_count', label: '评论最多', dir: 'desc' },
  { key: 'random', label: '随机', dir: 'desc' }
] as const

const subtitleFilters: { key: SubtitleFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'yes', label: '带字幕' },
  { key: 'no', label: '不带字幕' }
]

type SortKey = (typeof sorts)[number]['key']

const inputEl = ref<HTMLInputElement | null>(null)
const initialQuery = (props.initialQuery ?? '').trim()
const keyword = ref(initialQuery)
const committed = ref(initialQuery)
const activeSort = ref<SortKey>('release')
const activeDir = ref<'asc' | 'desc'>('desc')
const activeSubtitle = ref<SubtitleFilter>('all')
const { playlists: allPlaylists, ensureLoaded, badgeIds, namesForWork } = usePlaylistMeta()
const pickerOpen = ref(false)
/* ---------- 高级搜索 / 搜索记录 ---------- */
const showAdvanced = ref(false)
const advTag = ref('')
const advCircle = ref('')
const advVa = ref('')
const HISTORY_KEY = 'searchHistory'
const SAVED_KEY = 'savedSearches'
function loadStrList(key: string): string[] {
  try {
    const raw = window.api.ui.getState<string[]>(key)
    return Array.isArray(raw) ? raw.filter((x) => typeof x === 'string' && x.trim()) : []
  } catch {
    return []
  }
}
function saveStrList(key: string, list: string[]): void {
  try {
    window.api.ui.setState(key, list.slice(0, 20))
  } catch {
    // 忽略
  }
}
const searchHistory = ref<string[]>(loadStrList(HISTORY_KEY))
const savedSearches = ref<string[]>(loadStrList(SAVED_KEY))

function rememberSearch(key: string): void {
  const k = key.trim()
  if (!k) return
  const next = [k, ...searchHistory.value.filter((x) => x !== k)].slice(0, 20)
  searchHistory.value = next
  saveStrList(HISTORY_KEY, next)
}
function removeHistory(key: string): void {
  searchHistory.value = searchHistory.value.filter((x) => x !== key)
  saveStrList(HISTORY_KEY, searchHistory.value)
}
function toggleSaved(key?: string): void {
  const k = (key ?? committed.value).trim()
  if (!k) return
  if (savedSearches.value.includes(k)) {
    savedSearches.value = savedSearches.value.filter((x) => x !== k)
  } else {
    savedSearches.value = [k, ...savedSearches.value].slice(0, 20)
  }
  saveStrList(SAVED_KEY, savedSearches.value)
}
function runKeyword(k: string): void {
  const key = k.trim()
  if (!key) return
  keyword.value = key
  committed.value = key
  rememberSearch(key)
  emit('query', key)
  void run(1)
}
function buildAdvanced(): void {
  const parts: string[] = []
  if (advTag.value.trim()) parts.push(`$标签:${advTag.value.trim()}$`)
  if (advCircle.value.trim()) parts.push(`$社团:${advCircle.value.trim()}$`)
  if (advVa.value.trim()) parts.push(`$声优:${advVa.value.trim()}$`)
  if (parts.length === 0) return
  runKeyword(parts.join(' '))
}
const works = ref<WorkItem[]>([])
const workFilter = ref<WorkFilter>(defaultWorkFilter())
const { list: displayedWorks } = useFilteredWorks(works, workFilter)
const total = ref(0)
const page = ref(1)
const scrollEl = ref<HTMLElement | null>(null)
/** 每页数量跟随窗口宽高自适应：列数 × 一屏可放行数 */
const { pageSize } = useResponsiveGridPageSize(scrollEl, {
  minCardWidth: 168,
  gap: 18,
  cardInfoHeight: 108,
  headerOffset: 130,
  min: 1,
  max: 48,
  minRows: 2
})
const loading = ref(false)
const error = ref('')
const toastText = ref('')
let toastTimer: ReturnType<typeof setTimeout> | undefined
/** 首次加载完成前忽略窗口测量带来的每页数量初始化变化，避免重复请求 */
let initialLoaded = false
let stopHostChanged: (() => void) | null = null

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

const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))
const hasSearched = computed(() => committed.value.length > 0)

async function run(targetPage = 1): Promise<void> {
  const key = committed.value.trim()
  if (!key) return
  const startEpoch = hostEpoch()
  const usedPageSize = pageSize.value
  loading.value = true
  error.value = ''
  clearSelection()
  await ensureLoaded()
  if (startEpoch !== hostEpoch()) {
    loading.value = false
    return
  }
  try {
    const res = await window.api.search.works(key, {
      page: targetPage,
      pageSize: pageSize.value,
      order: activeSort.value,
      sort: activeDir.value,
      subtitleFilter: activeSubtitle.value,
      withPlaylists: badgeIds.value
    })
    if (startEpoch !== hostEpoch()) return
    if (res.ok && res.data) {
      works.value = res.data.works
      total.value = res.data.totalCount
      page.value = targetPage
    } else {
      works.value = []
      total.value = 0
      error.value = res.message || '搜索失败'
    }
  } catch (e) {
    if (startEpoch !== hostEpoch()) return
    works.value = []
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
    initialLoaded = true
    if (usedPageSize !== pageSize.value) scheduleResizeReload(true)
  }
}

function submit(): void {
  const key = keyword.value.trim()
  if (!key) {
    committed.value = ''
    works.value = []
    total.value = 0
    error.value = ''
    return
  }
  committed.value = key
  rememberSearch(key)
  emit('query', key)
  void run(1)
}

function clearInput(): void {
  keyword.value = ''
  committed.value = ''
  works.value = []
  total.value = 0
  error.value = ''
  emit('query', '')
  void nextTick(() => inputEl.value?.focus())
}

function selectSort(key: SortKey): void {
  if (activeSort.value === key) return
  activeSort.value = key
  const def = sorts.find((s) => s.key === key)
  activeDir.value = def && def.dir === 'asc' ? 'asc' : 'desc'
  if (committed.value) void run(1)
}

function toggleDir(): void {
  if (activeSort.value === 'random') return
  activeDir.value = activeDir.value === 'asc' ? 'desc' : 'asc'
  if (committed.value) void run(1)
}

async function confirmBatchPlaylist(ids: string[]): Promise<void> {
  if (selBusy.value) return
  const res = await batchPlaylist(ids, works.value, true)
  pickerOpen.value = false
  showToast(res.message)
  if (res.ok && committed.value) await run(page.value)
}

function selectSubtitle(key: SubtitleFilter): void {
  if (activeSubtitle.value === key) return
  activeSubtitle.value = key
  if (committed.value) void run(1)
}

function onCardClick(w: WorkItem): void {
  if (selectMode.value) toggleSelect(w)
  else emit('open', w)
}

async function confirmFavorite(): Promise<void> {
  if (selBusy.value) return
  const res = await addToFavorites(works.value)
  showToast(res.message)
}

function goPage(target: number): void {
  if (target < 1 || target > pageCount.value || target === page.value) return
  void run(target)
}

/** 窗口大小变化导致每页数量变化时，防抖后按新页大小重载当前页 */
let resizeReloadTimer: ReturnType<typeof setTimeout> | undefined
function scheduleResizeReload(force = false): void {
  if ((!initialLoaded && !force) || !committed.value) return
  if (resizeReloadTimer) clearTimeout(resizeReloadTimer)
  resizeReloadTimer = setTimeout(() => {
    if (loading.value) {
      scheduleResizeReload()
      return
    }
    if (!committed.value) return
    const next = Math.min(page.value, Math.max(1, Math.ceil(total.value / pageSize.value)))
    void run(next)
  }, 280)
}
watch(pageSize, () => scheduleResizeReload())

watch(
  () => props.initialQuery,
  (q) => {
    const query = (q ?? '').trim()
    if (!query || query === committed.value) return
    keyword.value = query
    committed.value = query
    void run(1)
  }
)

onMounted(() => {
  if (committed.value) void run(1)
  stopHostChanged = onHostChanged(() => {
    if (!committed.value) return
    void ensureLoaded(true)
    // 切换域名后按当前关键词与当前页码重新搜索，不回到第 1 页
    void run(page.value)
  })
})

onBeforeUnmount(() => {
  if (resizeReloadTimer) clearTimeout(resizeReloadTimer)
  stopHostChanged?.()
  stopHostChanged = null
})
</script>

<template>
  <div class="search-page">
    <div class="topbar">
      <div class="search-box">
        <span class="search-ico" v-html="ICONS.search"></span>
        <input
          ref="inputEl"
          v-model="keyword"
          type="text"
          placeholder="搜索作品名、RJ 号、社团名、声优名…"
          spellcheck="false"
          @keyup.enter="submit"
        />
        <button
          v-if="keyword"
          type="button"
          class="clear-btn"
          title="清空"
          v-html="ICONS.closeX"
          @click="clearInput"
        ></button>
        <button type="button" class="search-btn" @click="submit">搜索</button>
        <button
          type="button"
          class="adv-toggle"
          :class="{ on: showAdvanced }"
          title="按标签 / 社团 / 声优组合搜索"
          @click="showAdvanced = !showAdvanced"
        >
          高级
        </button>
      </div>
      <span class="status-chip">
        <i :class="{ off: !session.loggedIn }"></i>
        {{ session.loggedIn ? '已登录' : '未登录' }}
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
    </div>

    <div ref="scrollEl" class="scroll">
      <div v-if="showAdvanced" class="adv-panel">
        <input v-model="advTag" type="text" placeholder="标签，如 ASMR" spellcheck="false" @keyup.enter="buildAdvanced" />
        <input v-model="advCircle" type="text" placeholder="社团名" spellcheck="false" @keyup.enter="buildAdvanced" />
        <input v-model="advVa" type="text" placeholder="声优名" spellcheck="false" @keyup.enter="buildAdvanced" />
        <button type="button" class="adv-go" @click="buildAdvanced">组合搜索</button>
        <span class="adv-hint">多项组合为同时满足；也可直接在搜索框输入 $标签:xx$ $社团:xx$ $声优:xx$</span>
      </div>

      <div v-if="savedSearches.length || searchHistory.length" class="quick-row">
        <template v-if="savedSearches.length">
          <span class="quick-label">已保存</span>
          <button
            v-for="s in savedSearches"
            :key="'saved-' + s"
            type="button"
            class="quick-chip saved"
            :title="`点击搜索：${s}`"
            @click="runKeyword(s)"
          >
            {{ s }}
            <span class="quick-x" title="移除" @click.stop="toggleSaved(s)">×</span>
          </button>
        </template>
        <template v-if="searchHistory.length">
          <span class="quick-label">最近</span>
          <button
            v-for="h in searchHistory.slice(0, 8)"
            :key="'his-' + h"
            type="button"
            class="quick-chip"
            :title="`点击搜索：${h}`"
            @click="runKeyword(h)"
          >
            {{ h }}
            <span class="quick-x" title="删除记录" @click.stop="removeHistory(h)">×</span>
          </button>
        </template>
      </div>

      <div class="page-head">
        <div>
          <h1>搜索</h1>
          <p v-if="hasSearched">
            「{{ committed }}」的搜索结果
          </p>
          <p v-else>输入关键词、RJ 号或标签开始搜索。</p>
        </div>
        <div v-if="hasSearched && !loading && !error" class="total">
          {{ total > 0 ? `共 ${total.toLocaleString('zh-CN')} 条` : '' }}
          <button type="button" class="save-search" @click="toggleSaved()">
            {{ savedSearches.includes(committed) ? '★ 已保存' : '☆ 保存搜索' }}
          </button>
        </div>
      </div>

      <div v-if="hasSearched" class="sort-row">
        <span class="sort-label">
          <span class="sort-ico" v-html="ICONS.sort"></span>
          排序
        </span>
        <button
          v-for="s in sorts"
          :key="s.key"
          type="button"
          class="sort-chip"
          :class="{ active: activeSort === s.key }"
          @click="selectSort(s.key)"
        >
          {{ s.label }}
        </button>
        <button
          v-if="activeSort !== 'random'"
          type="button"
          class="sort-chip dir-chip"
          :title="activeDir === 'asc' ? '当前升序，点击切换降序' : '当前降序，点击切换升序'"
          @click="toggleDir"
        >
          {{ activeDir === 'asc' ? '↑ 升序' : '↓ 降序' }}
        </button>
        <span class="sort-divider"></span>
        <span class="sort-prefix">字幕</span>
        <button
          v-for="f in subtitleFilters"
          :key="f.key"
          type="button"
          class="sort-chip sub-chip"
          :class="{ active: activeSubtitle === f.key }"
          @click="selectSubtitle(f.key)"
        >
          {{ f.label }}
        </button>
      </div>

      <div v-if="hasSearched" class="filter-row">
        <WorkFilterPanel
          v-model="workFilter"
          :total="works.length"
          :shown="displayedWorks.length"
        />
      </div>

      <SelectionBar
        v-if="hasSearched && selectMode && displayedWorks.length > 0"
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

      <!-- 初始提示 -->
      <div v-if="!hasSearched && !loading" class="state">
        <span class="state-ico" v-html="ICONS.search"></span>
        <div class="state-title">搜点什么吧</div>
        <div class="state-msg">
          可以输入作品名、RJ 号（如 RJ01683351），也可以搜索社团名、声优名，或自我喜欢。
        </div>
      </div>

      <!-- 加载中 -->
      <div v-else-if="loading" class="grid" aria-hidden="true">
        <div v-for="i in pageSize" :key="i" class="sk-card">
          <div class="sk-cover"></div>
          <div class="sk-line w1"></div>
          <div class="sk-line w2"></div>
        </div>
      </div>

      <!-- 错误 -->
      <div v-else-if="error" class="state">
        <span class="state-ico" v-html="ICONS.alert"></span>
        <div class="state-title">搜索失败</div>
        <div class="state-msg">{{ error }}</div>
        <NetworkErrorHint />
        <button type="button" class="btn-primary" @click="run(page)">重试</button>
      </div>

      <!-- 无结果 -->
      <div v-else-if="displayedWorks.length === 0" class="state">
        <span class="state-ico" v-html="ICONS.search"></span>
        <div class="state-title">没有找到相关作品</div>
        <div class="state-msg">换个关键词或简化搜索词再试试。</div>
      </div>

      <!-- 结果 -->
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

        <div class="pager">
          <button type="button" class="pager-btn" :disabled="page <= 1" @click="goPage(page - 1)">
            上一页
          </button>
          <span class="pager-info">第 {{ page }} / {{ pageCount }} 页</span>
          <button
            type="button"
            class="pager-btn"
            :disabled="page >= pageCount"
            @click="goPage(page + 1)"
          >
            下一页
          </button>
        </div>
      </template>
    </div>
    <PlaylistPickerModal
      :open="pickerOpen"
      title="把所选作品加入歌单"
      :playlists="allPlaylists"
      :busy="selBusy"
      confirm-label="加入所选歌单"
      @close="pickerOpen = false"
      @confirm="confirmBatchPlaylist"
    />
    <AppToast :text="toastText" />
  </div>
</template>

<style scoped>
.search-page {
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
.search-box {
  flex: 1;
  max-width: 620px;
  display: flex;
  align-items: center;
  gap: 9px;
  height: 40px;
  padding: 0 6px 0 14px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.08);
  transition: border-color 0.15s, background 0.15s;
}
.search-box:focus-within {
  border-color: rgba(138, 180, 255, 0.45);
  background: rgba(255, 255, 255, 0.065);
}
.search-ico {
  display: inline-flex;
  color: var(--text-3);
}
.search-box input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  background: transparent;
  outline: none;
  color: var(--text);
  font-size: 13px;
  font-family: inherit;
}
.search-box input::placeholder {
  color: var(--text-3);
}
.clear-btn {
  flex: 0 0 auto;
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: 50%;
  display: inline-grid;
  place-items: center;
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-2);
  cursor: pointer;
}
.clear-btn:hover {
  background: rgba(255, 255, 255, 0.15);
  color: var(--text);
}
.search-btn {
  flex: 0 0 auto;
  height: 30px;
  padding: 0 16px;
  border: 0;
  border-radius: 999px;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.search-btn:hover {
  background: var(--accent-strong);
}
.status-chip {
  margin-left: auto;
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
  white-space: nowrap;
}
.status-chip i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ok);
}
.status-chip i.off {
  background: var(--text-3);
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
  gap: 16px;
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
  overflow-wrap: anywhere;
}
.page-head .total {
  font-size: 11.5px;
  color: var(--text-3);
  white-space: nowrap;
}
.sort-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 16px;
}
.sort-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-right: 2px;
  font-size: 11.5px;
  color: var(--text-3);
}
.sort-ico {
  display: inline-flex;
}
.sort-chip {
  height: 28px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.07);
  background: rgba(255, 255, 255, 0.045);
  color: var(--text-2);
  font-size: 11.5px;
  cursor: pointer;
  transition: all 0.15s;
}
.sort-chip:hover {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.16);
}
.sort-chip.active {
  background: var(--accent);
  color: var(--accent-ink);
  border-color: transparent;
  font-weight: 600;
}
.grid {
  margin-top: 18px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
  gap: 18px;
}

.sk-card {
  min-width: 0;
}
.sk-cover {
  aspect-ratio: 1 / 1;
  border-radius: var(--radius-md);
  background: rgba(255, 255, 255, 0.05);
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
  width: 84%;
}
.sk-line.w2 {
  width: 50%;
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

.pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  padding: 22px 0 6px;
}
.pager-btn {
  height: 32px;
  padding: 0 16px;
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
.pager-info {
  font-size: 11.5px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}

.state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 8px;
  padding: 72px 20px;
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
  max-width: 520px;
  line-height: 1.9;
}
.state-msg code {
  font-family: ui-monospace, Consolas, monospace;
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.06);
  color: var(--text-2);
}
.btn-primary {
  margin-top: 10px;
  height: 34px;
  padding: 0 16px;
  border: 0;
  border-radius: 10px;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
.btn-primary:hover {
  background: var(--accent-strong);
}

/* 多选收藏 / 字幕筛选 */
.multi-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.035);
  color: var(--text-2);
  font-size: 11px;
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
  width: 12px;
  height: 12px;
}
.sort-divider {
  width: 1px;
  height: 16px;
  margin: 0 2px;
  background: rgba(255, 255, 255, 0.11);
}
.sort-prefix {
  font-size: 11px;
  color: var(--text-3);
}
.sort-chip.sub-chip {
  height: 26px;
  padding: 0 11px;
  font-size: 11px;
}
.sort-chip.sub-chip.active {
  background: rgba(138, 180, 255, 0.18);
  color: var(--accent-strong);
  border-color: rgba(138, 180, 255, 0.5);
  font-weight: 500;
}
.filter-row {
  margin-top: 10px;
  display: flex;
  justify-content: flex-end;
}

.adv-toggle {
  height: 28px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: transparent;
  color: var(--text-2);
  font-size: 11px;
  cursor: pointer;
}
.adv-toggle.on {
  border-color: rgba(138, 180, 255, 0.45);
  color: var(--accent-strong);
  background: rgba(138, 180, 255, 0.12);
}
.adv-panel {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 2px 28px 6px;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.03);
}
.adv-panel input {
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text);
  font-size: 12px;
  outline: none;
  min-width: 140px;
  flex: 0 1 180px;
}
.adv-go {
  height: 30px;
  padding: 0 13px;
  border: 0;
  border-radius: 8px;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
}
.adv-hint {
  font-size: 10.5px;
  color: var(--text-3);
  flex-basis: 100%;
}
.quick-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 4px 28px 2px;
}
.quick-label {
  font-size: 10.5px;
  color: var(--text-3);
  margin-right: 2px;
}
.quick-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 8px 0 10px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-2);
  font-size: 11px;
  cursor: pointer;
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.quick-chip.saved {
  border-color: rgba(255, 190, 100, 0.35);
  color: #ffd28a;
}
.quick-chip:hover {
  border-color: rgba(138, 180, 255, 0.4);
  color: var(--text);
}
.quick-x {
  font-size: 12px;
  opacity: 0.6;
}
.quick-x:hover {
  opacity: 1;
  color: #ff9ea2;
}
.save-search {
  margin-left: 10px;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid rgba(255, 190, 100, 0.3);
  background: transparent;
  color: #ffd28a;
  font-size: 10.5px;
  cursor: pointer;
}
</style>
