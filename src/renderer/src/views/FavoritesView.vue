<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { WorkItem, WorkNote } from '../../../shared/types'
import { ICONS } from '../icons'
import { useSession } from '../composables/useSession'
import { useWorkSelection } from '../composables/useWorkSelection'
import { useWorkNotes, NOTES_CHANGED_EVENT } from '../composables/useWorkNotes'
import { useResponsiveGridPageSize } from '../composables/useResponsiveGridPageSize'
import { defaultWorkFilter, useFilteredWorks, type WorkFilter } from '../composables/useWorkFilters'
import WorkCard from '../components/WorkCard.vue'
import SelectionBar from '../components/SelectionBar.vue'
import AppToast from '../components/AppToast.vue'
import NetworkErrorHint from '../components/NetworkErrorHint.vue'
import WorkFilterPanel from '../components/WorkFilterPanel.vue'
import WorkNoteModal from '../components/WorkNoteModal.vue'
import PlaylistPickerModal from '../components/PlaylistPickerModal.vue'
import { usePlaylistMeta } from '../composables/usePlaylistMeta'
import { hostEpoch, onHostChanged } from '../composables/useHostChange'
import { editionGroupKey, editionLabels, workEditionLabel } from '../utils/edition'

const emit = defineEmits<{
  (e: 'open', work: WorkItem): void
  (e: 'navigate', key: string): void
}>()
const { state: session } = useSession()

const toastText = ref('')
let toastTimer: ReturnType<typeof setTimeout> | undefined

function showToast(msg: string): void {
  toastText.value = msg
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastText.value = ''
  }, 2600)
}

const { notes, load: loadNotes, save: saveNoteLocal, remove: removeNoteLocal } = useWorkNotes()
const noteWork = ref<WorkItem | null>(null)
const noteOpen = ref(false)

function noteFor(id: string): WorkNote | null {
  return notes.value[id] ?? null
}

function openNoteEditor(work: WorkItem): void {
  noteWork.value = work
  noteOpen.value = true
}

async function saveNote(rating: number | null, text: string): Promise<void> {
  const work = noteWork.value
  if (!work) return
  if (rating !== null) {
    try {
      const res = await window.api.favorites.set(String(work.id), rating)
      if (!res.ok) showToast(res.message || '评分同步失败')
    } catch {
      showToast('评分同步失败')
    }
  }
  saveNoteLocal(String(work.id), { rating, text })
  noteOpen.value = false
  showToast('评分与备注已保存')
}

function removeNote(): void {
  const work = noteWork.value
  if (!work) return
  removeNoteLocal(String(work.id))
  noteOpen.value = false
  showToast('已清除本机备注')
}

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
  removeFromFavorites,
  batchPlaylist
} = useWorkSelection()

function openFav(work: WorkItem): void {
  emit('open', { ...work, userRating: work.userRating ?? 5 })
}

/** 收藏列表排序：服务端 /api/review 的 updated_at 即收藏时间，desc 为最近收藏、asc 为最早收藏 */
const sorts = [
  { key: 'recent', label: '最近收藏', order: 'updated_at', sort: 'desc' },
  { key: 'oldest', label: '最早收藏', order: 'updated_at', sort: 'asc' },
  { key: 'release', label: '最新上架', order: 'release', sort: 'desc' },
  { key: 'dl_count', label: '人气最高', order: 'dl_count', sort: 'desc' },
  { key: 'rate_average_2dp', label: '评分最高', order: 'rate_average_2dp', sort: 'desc' },
  { key: 'price', label: '价格', order: 'price', sort: 'asc' },
  { key: 'nsfw', label: '全年龄优先', order: 'nsfw', sort: 'asc' },
  { key: 'review_count', label: '评论最多', order: 'review_count', sort: 'desc' },
  { key: 'random', label: '随机', order: 'random', sort: 'desc' }
] as const
type SortKey = (typeof sorts)[number]['key']

const FAV_STORAGE_KEY = 'happiear:favState'

interface SavedFavState {
  sort: SortKey
  page: number
}

function loadFavState(): SavedFavState {
  const fallback: SavedFavState = { sort: 'recent', page: 1 }
  let d: Partial<SavedFavState> | null = null
  try {
    const fromMain = window.api.ui.getState<Partial<SavedFavState>>('favorites')
    if (fromMain && typeof fromMain === 'object') d = fromMain
  } catch {
    d = null
  }
  if (!d) {
    try {
      const raw = localStorage.getItem(FAV_STORAGE_KEY)
      if (raw) d = JSON.parse(raw) as Partial<SavedFavState>
    } catch {
      d = null
    }
  }
  if (!d) return fallback
  const sort = sorts.some((s) => s.key === d!.sort) ? (d!.sort as SortKey) : 'recent'
  const p = Math.floor(Number(d!.page))
  return { sort, page: Number.isFinite(p) && p >= 1 ? p : 1 }
}

const savedFav = loadFavState()
const activeSort = ref<SortKey>(savedFav.sort)
const works = ref<WorkItem[]>([])
const workFilter = ref<WorkFilter>(defaultWorkFilter())
const { list: displayedWorks } = useFilteredWorks(works, workFilter)
const { playlists: allPlaylists, ensureLoaded, badgeIds, namesForWork } = usePlaylistMeta()
const pickerOpen = ref(false)
const groupByEdition = ref(false)

/** 我的评分分布（来自本机评分记录） */
const ratingDist = computed(() => {
  const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  let total = 0
  for (const w of works.value) {
    const r = notes.value[w.id]?.rating ?? w.userRating ?? null
    if (r && r >= 1 && r <= 5) {
      counts[r] = (counts[r] ?? 0) + 1
      total++
    }
  }
  return { counts, total }
})

/** 按同源作品分组（edition_id） */
const editionGroups = computed(() => {
  if (!groupByEdition.value) return null
  const map = new Map<string, WorkItem[]>()
  for (const w of displayedWorks.value) {
    const k = editionGroupKey(w)
    const arr = map.get(k)
    if (arr) arr.push(w)
    else map.set(k, [w])
  }
  return Array.from(map, ([key, list]) => ({
    key,
    list,
    labels: editionLabels(list),
    presentLabels: list.map((w) => workEditionLabel(w)).filter(Boolean)
  }))
})

/** 为某同源组补齐尚未收藏的其他语言版本 */
const sameBusy = ref('')
async function fillSameEditions(groupKey: string, list: WorkItem[]): Promise<void> {
  if (sameBusy.value) return
  const seed = list[0]
  if (!seed?.id) return
  sameBusy.value = groupKey
  try {
    const plain = JSON.parse(JSON.stringify(seed)) as WorkItem
    const matches = await window.api.works.sameEdition(plain, true)
    const missing = matches.filter((m) => !m.inFavorites && m.work?.id)
    let added = 0
    for (const m of missing) {
      try {
        const res = await window.api.favorites.set(m.work.id, 5)
        if (res.ok) {
          added++
        }
      } catch {
        // 单个失败继续
      }
    }
    if (added > 0) {
      showToast(`已补齐 ${added} 个同源语言版本`)
      await load(page.value)
    } else {
      showToast(missing.length === 0 ? '该作品没有可补齐的同源版本' : '补齐失败，请稍后重试')
    }
  } catch {
    showToast('查询同源版本失败')
  } finally {
    sameBusy.value = ''
  }
}

async function confirmBatchPlaylist(ids: string[]): Promise<void> {
  if (selBusy.value) return
  const res = await batchPlaylist(ids, works.value, true)
  pickerOpen.value = false
  showToast(res.message)
  if (res.ok) await load(page.value)
}
const total = ref(0)
const page = ref(savedFav.page)
const scrollEl = ref<HTMLElement | null>(null)
/** 每页数量跟随窗口宽高自适应：列数 × 一屏可放行数 */
const { pageSize } = useResponsiveGridPageSize(scrollEl, {
  minCardWidth: 168,
  gap: 18,
  cardInfoHeight: 108,
  headerOffset: 96,
  min: 1,
  max: 48,
  minRows: 2
})
const loading = ref(false)
const error = ref('')

const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))

function persistFav(): void {
  const payload: SavedFavState = { sort: activeSort.value, page: page.value }
  try {
    window.api.ui.setState('favorites', payload)
  } catch {
    // 存储失败不影响使用
  }
  try {
    localStorage.setItem(FAV_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // 存储失败不影响使用
  }
}

async function load(targetPage = page.value): Promise<void> {
  if (loading.value) return
  const startEpoch = hostEpoch()
  const usedPageSize = pageSize.value
  loading.value = true
  error.value = ''
  clearSelection()
  const sortDef = sorts.find((s) => s.key === activeSort.value) ?? sorts[0]
  const requested = Math.max(1, Math.floor(Number(targetPage)) || 1)
  await ensureLoaded()
  if (startEpoch !== hostEpoch()) {
    loading.value = false
    return
  }
  try {
    let current = requested
    let res = await window.api.favorites.list({
      page: current,
      pageSize: pageSize.value,
      order: sortDef.order,
      sort: sortDef.sort,
      withPlaylists: badgeIds.value
    })
    if (startEpoch !== hostEpoch()) return
    // 收藏减少后原页码可能超出范围，自动退回最后一页
    if (res.ok && res.data && res.data.works.length === 0 && res.data.totalCount > 0 && current > 1) {
      const last = Math.max(1, Math.ceil(res.data.totalCount / pageSize.value))
      if (last !== current) {
        current = last
        res = await window.api.favorites.list({
          page: current,
          pageSize: pageSize.value,
          order: sortDef.order,
          sort: sortDef.sort,
          withPlaylists: badgeIds.value
        })
        if (startEpoch !== hostEpoch()) return
      }
    }
    if (res.ok && res.data) {
      works.value = res.data.works
      total.value = res.data.totalCount
      page.value = res.data.page || current
      persistFav()
    } else {
      works.value = []
      total.value = 0
      error.value = res.message || '加载收藏失败'
    }
  } catch (e) {
    if (startEpoch !== hostEpoch()) return
    works.value = []
    total.value = 0
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
    initialLoaded = true
    if (usedPageSize !== pageSize.value) scheduleResizeReload(true)
    if (pendingHostReload) {
      pendingHostReload = false
      void load(page.value)
    }
  }
}

function selectSort(key: SortKey): void {
  if (activeSort.value === key) return
  activeSort.value = key
  page.value = 1
  persistFav()
  void load(1)
}

async function confirmRemove(): Promise<void> {
  if (selBusy.value) return
  const pageCountBefore = works.value.length
  const res = await removeFromFavorites(works.value)
  showToast(res.message)
  if (res.removed > 0) {
    const nextPage = res.removed >= pageCountBefore && page.value > 1 ? page.value - 1 : page.value
    await load(nextPage)
  }
}

/** 首次加载完成前忽略测量初始化引起的每页数量变化，避免重复请求 */
let initialLoaded = false
let pendingHostReload = false
let stopHostChanged: (() => void) | null = null

/** 切换域名后按当前页码 / 排序原地刷新收藏列表 */
function onHostChangeReload(): void {
  clearSelection()
  void ensureLoaded(true)
  if (loading.value) {
    pendingHostReload = true
    return
  }
  void load(page.value)
}

/** 窗口大小变化导致每页数量变化时，防抖后按新页大小重载当前页 */
let resizeReloadTimer: ReturnType<typeof setTimeout> | undefined
function scheduleResizeReload(force = false): void {
  if (!initialLoaded && !force) return
  if (resizeReloadTimer) clearTimeout(resizeReloadTimer)
  resizeReloadTimer = setTimeout(() => {
    if (loading.value) {
      scheduleResizeReload()
      return
    }
    void load(page.value)
  }, 280)
}
watch(pageSize, () => scheduleResizeReload())

onMounted(() => {
  loadNotes()
  window.addEventListener(NOTES_CHANGED_EVENT, loadNotes)
  stopHostChanged = onHostChanged(onHostChangeReload)
  void load(savedFav.page)
})
onBeforeUnmount(() => {
  window.removeEventListener(NOTES_CHANGED_EVENT, loadNotes)
  stopHostChanged?.()
  stopHostChanged = null
  if (resizeReloadTimer) clearTimeout(resizeReloadTimer)
})
</script>

<template>
  <div class="favs">
    <div class="topbar">
      <div class="title-chip">
        <span class="ico" v-html="ICONS.heart"></span>
        <span>我的收藏</span>
        <span v-if="total > 0" class="num">{{ total.toLocaleString('zh-CN') }}</span>
      </div>
      <div class="sort-row">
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
      </div>
      <button
        type="button"
        class="multi-btn"
        :class="{ active: selectMode }"
        :disabled="loading || works.length === 0"
        :title="selectMode ? '退出多选' : '单选或多选作品，批量取消收藏'"
        @click="toggleMode"
      >
        <span v-html="ICONS.heart"></span>
        {{ selectMode ? '退出多选' : '多选取消' }}
      </button>
      <button
        type="button"
        class="icon-btn"
        title="刷新"
        :disabled="loading"
        @click="load(page)"
      >
        <span v-html="ICONS.refresh"></span>
      </button>
    </div>

    <div ref="scrollEl" class="scroll">
      <div class="page-head">
        <div>
          <h1>我的收藏</h1>
          <p>你在网站收藏 / 评分过的作品都会出现在这里。</p>
        </div>
        <div class="total">{{ total > 0 && !loading ? `共 ${total.toLocaleString('zh-CN')} 部` : '' }}</div>
      </div>

      <div class="dist-row">
        <span class="dist-label">本页评分分布</span>
        <span v-for="n in [5, 4, 3, 2, 1]" :key="n" class="dist-item" :title="`${n} 星 ${ratingDist.counts[n] ?? 0} 部`">
          ★{{ n }} <b>{{ ratingDist.counts[n] ?? 0 }}</b>
        </span>
        <span class="dist-total">{{ ratingDist.total > 0 ? `已评 ${ratingDist.total} 部` : '尚未评分' }}</span>
        <button
          type="button"
          class="edition-toggle"
          :class="{ on: groupByEdition }"
          title="按同源语言版本（简 / 繁 / 日 / 韩）归组显示"
          @click="groupByEdition = !groupByEdition"
        >
          同源分组
        </button>
      </div>

      <div class="filter-row">
        <WorkFilterPanel
          v-model="workFilter"
          :total="works.length"
          :shown="displayedWorks.length"
        />
      </div>

      <SelectionBar
        v-if="selectMode && displayedWorks.length > 0"
        :count="selectedIds.length"
        :total="displayedWorks.length"
        :all-selected="allSelected(displayedWorks)"
        :busy="selBusy"
        :progress-done="selProgress.done"
        :progress-total="selProgress.total"
        action-label="取消收藏"
        busy-label="取消中"
        danger
        extra-label="加入歌单…"
        @toggle-all="toggleSelectAll(displayedWorks)"
        @clear="clearSelection"
        @confirm="confirmRemove"
        @extra="pickerOpen = true"
        @exit="exitSelect"
      />

      <div v-if="loading" class="grid" aria-hidden="true">
        <div v-for="i in pageSize" :key="i" class="sk-card">
          <div class="sk-cover"></div>
          <div class="sk-line w1"></div>
          <div class="sk-line w2"></div>
        </div>
      </div>

      <div v-else-if="error" class="state">
        <span class="state-ico" v-html="ICONS.alert"></span>
        <div class="state-title">加载收藏失败</div>
        <div class="state-msg">{{ error }}</div>
        <NetworkErrorHint />
        <div class="state-actions">
          <button type="button" class="btn-primary" @click="load(page)">重试</button>
          <button
            v-if="!session.loggedIn"
            type="button"
            class="btn-ghost"
            @click="emit('navigate', 'settings')"
          >
            前往设置登录
          </button>
        </div>
      </div>

      <div v-else-if="displayedWorks.length === 0" class="state">
        <span class="state-ico" v-html="ICONS.heart"></span>
        <div class="state-title">还没有收藏</div>
        <div class="state-msg">进入任意作品详情页，点击「收藏」即可加入这里。</div>
      </div>

      <template v-else-if="groupByEdition && editionGroups">
        <section v-for="g in editionGroups" :key="g.key" class="edition-group">
          <div class="edition-head">
            <span class="edition-title">
              同源作品
              <em v-if="g.list.length > 1">{{ g.list.length }} 个版本</em>
            </span>
            <span class="edition-labels">
              已收：{{ g.presentLabels.join(' / ') || '—' }}
              <template v-if="g.labels.length > g.presentLabels.length">
                · 全部版本：{{ g.labels.join(' / ') }}
              </template>
            </span>
            <button
              type="button"
              class="fill-btn"
              :disabled="sameBusy === g.key"
              @click="fillSameEditions(g.key, g.list)"
            >
              {{ sameBusy === g.key ? '检查中…' : '补齐同源版本' }}
            </button>
          </div>
          <div class="grid">
            <WorkCard
              v-for="w in g.list"
              :key="w.id || w.rj || w.title"
              :work="w"
              :playlist-names="namesForWork(w)"
              :selectable="selectMode"
              :selected="selectMode && isSelected(w)"
              :note="noteFor(w.id)"
              @open="openFav"
              @select="toggleSelect"
              @note="openNoteEditor"
            />
          </div>
        </section>
        <div class="pager">
          <button type="button" class="pager-btn" :disabled="page <= 1" @click="load(page - 1)">上一页</button>
          <span class="pager-info">第 {{ page }} / {{ pageCount }} 页</span>
          <button type="button" class="pager-btn" :disabled="page >= pageCount" @click="load(page + 1)">下一页</button>
        </div>
      </template>

      <template v-else>
        <div class="grid">
          <WorkCard
            v-for="w in displayedWorks"
            :key="w.id || w.rj || w.title"
            :work="w"
            :playlist-names="namesForWork(w)"
            :selectable="selectMode"
            :selected="selectMode && isSelected(w)"
            :note="noteFor(w.id)"
            @open="openFav"
            @select="toggleSelect"
            @note="openNoteEditor"
          />
        </div>
        <div class="pager">
          <button type="button" class="pager-btn" :disabled="page <= 1" @click="load(page - 1)">
            上一页
          </button>
          <span class="pager-info">第 {{ page }} / {{ pageCount }} 页</span>
          <button
            type="button"
            class="pager-btn"
            :disabled="page >= pageCount"
            @click="load(page + 1)"
          >
            下一页
          </button>
        </div>
      </template>
    </div>
    <PlaylistPickerModal
      :open="pickerOpen"
      title="把所选收藏加入歌单"
      :playlists="allPlaylists"
      :busy="selBusy"
      confirm-label="加入所选歌单"
      @close="pickerOpen = false"
      @confirm="confirmBatchPlaylist"
    />
    <WorkNoteModal
      :open="noteOpen"
      :work="noteWork"
      :note="noteWork ? noteFor(noteWork.id) : null"
      @close="noteOpen = false"
      @save="saveNote"
      @remove="removeNote"
    />
    <AppToast :text="toastText" />
  </div>
</template>

<style scoped>
.favs {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.topbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 28px 8px;
  flex-wrap: wrap;
}
.title-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 13px;
  border-radius: 999px;
  background: rgba(138, 180, 255, 0.1);
  border: 1px solid rgba(138, 180, 255, 0.22);
  color: var(--accent-strong);
  font-size: 12.5px;
  font-weight: 500;
}
.title-chip .ico {
  display: inline-flex;
}
.title-chip .num {
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 999px;
  background: rgba(138, 180, 255, 0.2);
  font-variant-numeric: tabular-nums;
}
.sort-row {
  display: flex;
  gap: 6px;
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
.multi-btn {
  margin-left: auto;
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
.multi-btn:hover:not(:disabled) {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.07);
}
.multi-btn.active {
  color: var(--accent-strong);
  border-color: rgba(138, 180, 255, 0.45);
  background: rgba(138, 180, 255, 0.14);
}
.multi-btn:disabled {
  opacity: 0.45;
  cursor: default;
}
.multi-btn :deep(svg) {
  width: 13px;
  height: 13px;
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
}
.icon-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.07);
  color: var(--text);
}
.icon-btn:disabled {
  opacity: 0.5;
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
}
.page-head .total {
  font-size: 11.5px;
  color: var(--text-3);
  white-space: nowrap;
}

.grid {
  margin-top: 18px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
  gap: 18px;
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
}
.btn-primary {
  border: 0;
  background: var(--accent);
  color: var(--accent-ink);
  font-weight: 600;
}
.btn-ghost {
  background: transparent;
  color: var(--text-2);
  border: 1px solid rgba(255, 255, 255, 0.12);
}
.filter-row {
  margin-top: 10px;
  display: flex;
  justify-content: flex-end;
}

.dist-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin: 0 28px 4px;
  padding: 7px 12px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.06);
  background: rgba(255, 255, 255, 0.025);
  font-size: 11px;
  color: var(--text-3);
}
.dist-label {
  color: var(--text-2);
}
.dist-item b {
  color: #ffd28a;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.dist-total {
  margin-left: auto;
}
.edition-toggle {
  height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: transparent;
  color: var(--text-2);
  font-size: 10.5px;
  cursor: pointer;
}
.edition-toggle.on {
  border-color: rgba(138, 180, 255, 0.45);
  background: rgba(138, 180, 255, 0.12);
  color: var(--accent-strong);
}
.edition-group {
  margin-top: 16px;
}
.edition-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid rgba(138, 180, 255, 0.2);
  background: rgba(138, 180, 255, 0.06);
  font-size: 11.5px;
  color: var(--text-2);
}
.edition-title em {
  font-style: normal;
  color: var(--text-3);
  margin-left: 6px;
}
.edition-labels {
  flex: 1;
  min-width: 0;
  color: var(--text-3);
  font-size: 11px;
}
.fill-btn {
  height: 26px;
  padding: 0 11px;
  border-radius: 999px;
  border: 0;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
}
.fill-btn:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
