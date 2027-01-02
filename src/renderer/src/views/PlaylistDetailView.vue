<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { PlaylistItem, SubtitleFilter, WorkItem } from '../../../shared/types'
import { ICONS } from '../icons'
import { useSession } from '../composables/useSession'
import { useWorkSelection } from '../composables/useWorkSelection'
import { useResponsiveGridPageSize } from '../composables/useResponsiveGridPageSize'
import { defaultWorkFilter, useFilteredWorks, type WorkFilter } from '../composables/useWorkFilters'
import WorkCard from '../components/WorkCard.vue'
import PlaylistFormModal from '../components/PlaylistFormModal.vue'
import SelectionBar from '../components/SelectionBar.vue'
import NetworkErrorHint from '../components/NetworkErrorHint.vue'
import WorkFilterPanel from '../components/WorkFilterPanel.vue'
import PlaylistPickerModal from '../components/PlaylistPickerModal.vue'
import { usePlaylistMeta } from '../composables/usePlaylistMeta'
import { hostEpoch, onHostChanged } from '../composables/useHostChange'

const props = defineProps<{ playlist: PlaylistItem }>()
const emit = defineEmits<{
  (e: 'back'): void
  (e: 'deleted'): void
  (e: 'open', work: WorkItem): void
}>()

const { state: session } = useSession()

function rawDisplayName(p: PlaylistItem): string {
  if (p.name === '__SYS_PLAYLIST_LIKED') return '我喜欢的'
  if (p.name === '__SYS_PLAYLIST_MARKED') return '我标记的'
  return p.name
}

const isSystem = computed(() => props.playlist.name.startsWith('__SYS_PLAYLIST'))
const localName = ref(rawDisplayName(props.playlist))
const localDesc = ref(props.playlist.description)
const localPrivacy = ref(props.playlist.privacy)

const works = ref<WorkItem[]>([])
const workFilter = ref<WorkFilter>(defaultWorkFilter())
const { list: displayedWorks } = useFilteredWorks(works, workFilter)
const { playlists: allPlaylists, ensureLoaded, badgeIds, namesForWork } = usePlaylistMeta()
const pickerOpen = ref(false)

const sorts = [
  { key: 'release', label: '最新上架', order: 'release', sort: 'desc' },
  { key: 'dl_count', label: '人气最高', order: 'dl_count', sort: 'desc' },
  { key: 'rate_average_2dp', label: '评分最高', order: 'rate_average_2dp', sort: 'desc' },
  { key: 'price', label: '价格', order: 'price', sort: 'asc' },
  { key: 'nsfw', label: '全年龄优先', order: 'nsfw', sort: 'asc' },
  { key: 'review_count', label: '评论最多', order: 'review_count', sort: 'desc' },
  { key: 'random', label: '随机', order: 'random', sort: 'desc' }
] as const
type SortKey = (typeof sorts)[number]['key']
const activeSort = ref<SortKey>('release')
const subtitleFilters: { key: SubtitleFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'yes', label: '带字幕' },
  { key: 'no', label: '不带字幕' }
]
const activeSubtitle = ref<SubtitleFilter>('all')
const total = ref(0)
const page = ref(1)
const scrollEl = ref<HTMLElement | null>(null)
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
const loading = ref(true)
const error = ref('')
const coverBroken = ref(false)

const toastText = ref('')
let toastTimer: number | undefined

function toast(msg: string): void {
  toastText.value = msg
  if (toastTimer) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toastText.value = ''
  }, 2300)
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
  addToFavorites,
  batchPlaylist
} = useWorkSelection()

function selectSort(key: SortKey): void {
  if (activeSort.value === key) return
  activeSort.value = key
  void load(1)
}

function selectSubtitle(key: SubtitleFilter): void {
  if (activeSubtitle.value === key) return
  activeSubtitle.value = key
  void load(1)
}

async function confirmBatchPlaylist(ids: string[]): Promise<void> {
  if (selBusy.value) return
  const res = await batchPlaylist(ids, works.value, true)
  pickerOpen.value = false
  toast(res.message)
  if (res.ok) await load(1)
}

/** 歌单内重复作品检查（发现重复时由用户确认后移除） */
const dedupeBusy = ref(false)
async function dedupePlaylist(): Promise<void> {
  if (dedupeBusy.value || isSystem.value) return
  dedupeBusy.value = true
  try {
    const seen = new Set<string>()
    const dup: string[] = []
    for (let p = 1; p <= 200; p++) {
      const res = await window.api.playlist.works(props.playlist.id, {
        page: p,
        pageSize: 48,
        order: 'release',
        sort: 'desc'
      })
      if (!res.ok || !res.data) break
      for (const w of res.data.works) {
        const id = String(w.id || '')
        if (!id) continue
        if (seen.has(id)) dup.push(id)
        else seen.add(id)
      }
      if (res.data.works.length < 48) break
      if (res.data.totalCount && p * 48 >= res.data.totalCount) break
    }
    const unique = Array.from(new Set(dup))
    if (unique.length === 0) {
      toast('没有发现重复作品')
      return
    }
    if (!window.confirm(`检测到 ${unique.length} 个重复作品，确认移除重复项吗？`)) return
    const res = await window.api.playlist.removeWorks(props.playlist.id, unique)
    toast(res.ok ? `已移除 ${unique.length} 个重复作品` : res.message || '去重失败')
    if (res.ok) await load(1)
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e))
  } finally {
    dedupeBusy.value = false
  }
}

async function confirmFavorite(): Promise<void> {
  if (selBusy.value) return
  const res = await addToFavorites(works.value)
  toast(res.message)
}

const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))

async function load(targetPage = page.value): Promise<void> {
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
  const sortDef = sorts.find((x) => x.key === activeSort.value) ?? sorts[0]
  try {
    const res = await window.api.playlist.works(props.playlist.id, {
      page: targetPage,
      pageSize: pageSize.value,
      order: sortDef.order,
      sort: sortDef.sort,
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
      error.value = res.message || '加载播放列表失败'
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

function goPage(target: number): void {
  if (target < 1 || target > pageCount.value || target === page.value) return
  void load(target)
}

/** 首次加载完成前忽略测量初始化引起的每页数量变化，避免重复请求 */
let initialLoaded = false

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
    const next = Math.min(page.value, Math.max(1, Math.ceil(total.value / pageSize.value)))
    void load(next)
  }, 280)
}
watch(pageSize, () => scheduleResizeReload())

let stopHostChanged: (() => void) | null = null
onMounted(() => {
  void load(1)
  stopHostChanged = onHostChanged(() => {
    void ensureLoaded(true)
    // 切换域名后按当前页码 / 排序 / 筛选原地刷新歌单
    void load(page.value)
  })
})

onBeforeUnmount(() => {
  stopHostChanged?.()
  stopHostChanged = null
  if (resizeReloadTimer) clearTimeout(resizeReloadTimer)
})

async function removeWork(work: WorkItem): Promise<void> {
  if (!work.id) return
  const res = await window.api.playlist.removeWorks(props.playlist.id, [work.id])
  if (res.ok) {
    toast('已从播放列表移除')
    const nextPage = works.value.length === 1 && page.value > 1 ? page.value - 1 : page.value
    await load(nextPage)
  } else {
    toast(res.message || '移除失败')
  }
}

/* ---------- 编辑 ---------- */
const showEdit = ref(false)
const saving = ref(false)
const formError = ref('')

function openEdit(): void {
  formError.value = ''
  showEdit.value = true
}

async function submitEdit(payload: {
  name: string
  description: string
  privacy: number
}): Promise<void> {
  saving.value = true
  formError.value = ''
  try {
    const res = await window.api.playlist.update({ id: props.playlist.id, ...payload })
    if (res.ok) {
      localName.value = payload.name
      localDesc.value = payload.description
      localPrivacy.value = payload.privacy
      showEdit.value = false
      toast('已保存')
    } else {
      formError.value = res.message || '保存失败'
    }
  } catch (e) {
    formError.value = e instanceof Error ? e.message : String(e)
  } finally {
    saving.value = false
  }
}

async function removePlaylist(): Promise<void> {
  if (!window.confirm(`确定删除播放列表《${localName.value}》吗？删除后无法恢复。`)) return
  const res = await window.api.playlist.remove(props.playlist.id)
  if (res.ok) {
    emit('deleted')
  } else {
    toast(res.message || '删除失败')
  }
}
</script>

<template>
  <div class="pd">
    <div class="topbar">
      <button type="button" class="back" @click="emit('back')">
        <span class="back-ico" v-html="ICONS.arrowRight"></span>
        播放列表
      </button>
      <span class="crumb">播放列表详情</span>
    </div>

    <div ref="scrollEl" class="scroll">
      <section class="pd-head">
        <div class="pd-cover" :class="{ masked: session.nonPrivate }">
          <template v-if="session.nonPrivate">
            <div class="masked-tile">
              <span v-html="ICONS.eyeOff"></span>
              <em>封面已隐藏</em>
            </div>
          </template>
          <template v-else-if="playlist.cover && !coverBroken">
            <img :src="playlist.cover" alt="" referrerpolicy="no-referrer" @error="coverBroken = true" />
          </template>
          <div v-else class="cover-fallback">
            <span v-html="ICONS.playlists"></span>
          </div>
        </div>

        <div class="pd-info">
          <div class="pd-name" :class="{ masked: session.nonPrivate }">
            {{ session.nonPrivate ? '名称已隐藏' : localName }}
            <span v-if="!session.nonPrivate && isSystem" class="tag">系统</span>
            <span v-else-if="!session.nonPrivate && localPrivacy !== 0" class="tag">私密</span>
          </div>
          <div v-if="!session.nonPrivate && localDesc" class="pd-desc">{{ localDesc }}</div>
          <div class="pd-meta">
            {{ loading ? '加载中…' : `共 ${total.toLocaleString('zh-CN')} 部作品` }}
            <span class="sep">·</span>
            更新于 {{ playlist.updatedAt ? playlist.updatedAt.slice(0, 10) : '—' }}
          </div>
          <div class="pd-actions">
            <button type="button" class="btn-ghost" :disabled="loading" @click="load(page)">
              刷新
            </button>
            <button
              type="button"
              class="btn-ghost"
              :class="{ active: selectMode }"
              :disabled="loading || works.length === 0"
              :title="selectMode ? '退出多选收藏' : '多选作品，批量加入我的收藏'"
              @click="toggleMode"
            >
              {{ selectMode ? '退出多选' : '多选收藏' }}
            </button>
            <template v-if="!isSystem">
              <button type="button" class="btn-ghost" :disabled="dedupeBusy" @click="dedupePlaylist">
                {{ dedupeBusy ? '检查中…' : '检查重复' }}
              </button>
              <button type="button" class="btn-ghost" @click="openEdit">编辑</button>
              <button type="button" class="btn-danger" @click="removePlaylist">删除</button>
            </template>
          </div>
        </div>
      </section>

      <div class="pd-tools">
        <button
          v-for="s in sorts"
          :key="s.key"
          type="button"
          class="pd-chip"
          :class="{ active: activeSort === s.key }"
          @click="selectSort(s.key)"
        >
          {{ s.label }}
        </button>
        <span class="pd-sep"></span>
        <span class="pd-prefix">字幕</span>
        <button
          v-for="f in subtitleFilters"
          :key="f.key"
          type="button"
          class="pd-chip"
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

      <SelectionBar
        v-if="selectMode && displayedWorks.length > 0"
        :count="selectedIds.length"
        :total="displayedWorks.length"
        :all-selected="allSelected(displayedWorks)"
        :busy="selBusy"
        :progress-done="selProgress.done"
        :progress-total="selProgress.total"
        extra-label="复制到其他歌单…"
        @toggle-all="toggleSelectAll(displayedWorks)"
        @clear="clearSelection"
        @confirm="confirmFavorite"
        @extra="pickerOpen = true"
        @exit="exitSelect"
      />

      <!-- 加载中 -->
      <div v-if="loading" class="grid" aria-hidden="true">
        <div v-for="i in pageSize" :key="i" class="sk-card">
          <div class="sk-cover"></div>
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
        <button type="button" class="btn-primary" @click="load(page)">重试</button>
      </div>

      <!-- 空 -->
      <div v-else-if="displayedWorks.length === 0" class="state">
        <span class="state-ico" v-html="ICONS.playlists"></span>
        <div class="state-title">这个播放列表还没有作品</div>
        <div class="state-msg">在网站端加入作品后再刷新这里即可看到。</div>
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
            :removable="!isSystem && !selectMode"
            @open="emit('open', $event)"
            @remove="removeWork"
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
      title="把所选作品复制到歌单"
      :playlists="allPlaylists"
      :busy="selBusy"
      confirm-label="复制到所选歌单"
      @close="pickerOpen = false"
      @confirm="confirmBatchPlaylist"
    />
    <PlaylistFormModal
      :open="showEdit"
      mode="edit"
      :initial-name="localName"
      :initial-description="localDesc"
      :initial-privacy="localPrivacy"
      :submitting="saving"
      :error="formError"
      @close="showEdit = false"
      @submit="submitEdit"
    />

    <Transition name="toast">
      <div v-if="toastText" class="pd-toast">{{ toastText }}</div>
    </Transition>
  </div>
</template>

<style scoped>
.pd {
  position: relative;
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
  padding: 12px 28px 18px;
}

.pd-head {
  display: flex;
  gap: 22px;
  align-items: center;
}
.pd-cover {
  position: relative;
  width: 148px;
  height: 148px;
  flex: 0 0 148px;
  border-radius: var(--radius-lg);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: linear-gradient(150deg, #1d2a44, #0c1220);
  box-shadow: 0 16px 36px rgba(0, 0, 0, 0.4);
}
.pd-cover img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.cover-fallback {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--text-3);
}
.cover-fallback :deep(svg) {
  width: 34px;
  height: 34px;
}
.pd-cover.masked {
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
  gap: 6px;
  color: var(--text-3);
}
.masked-tile em {
  font-style: normal;
  font-size: 10.5px;
  letter-spacing: 0.4px;
}
.pd-info {
  min-width: 0;
  flex: 1;
}
.pd-name {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 20px;
  font-weight: 650;
  color: var(--text);
  overflow-wrap: anywhere;
}
.pd-name.masked {
  color: var(--text-2);
  letter-spacing: 1px;
  font-weight: 500;
}
.tag {
  font-size: 10px;
  font-weight: 400;
  padding: 2px 7px;
  border-radius: 6px;
  color: var(--accent-strong);
  background: rgba(138, 180, 255, 0.12);
  border: 1px solid rgba(138, 180, 255, 0.25);
}
.pd-desc {
  margin-top: 7px;
  font-size: 12px;
  color: var(--text-2);
  line-height: 1.7;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.pd-meta {
  margin-top: 9px;
  font-size: 11.5px;
  color: var(--text-3);
}
.pd-meta .sep {
  margin: 0 6px;
  opacity: 0.5;
}
.pd-actions {
  display: flex;
  gap: 8px;
  margin-top: 14px;
  flex-wrap: wrap;
}
.btn-ghost,
.btn-danger {
  height: 32px;
  padding: 0 13px;
  border-radius: 9px;
  font-size: 12px;
  cursor: pointer;
  background: transparent;
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: var(--text-2);
  transition: all 0.15s;
}
.btn-ghost:hover:not(:disabled) {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.2);
}
.btn-ghost.active {
  color: var(--accent-strong);
  border-color: rgba(138, 180, 255, 0.45);
  background: rgba(138, 180, 255, 0.12);
}
.btn-ghost:disabled {
  opacity: 0.5;
  cursor: default;
}
.btn-danger:hover {
  color: #ff9ea2;
  border-color: rgba(229, 72, 77, 0.45);
  background: rgba(229, 72, 77, 0.08);
}

.grid {
  margin-top: 20px;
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
}
.pager-btn:hover:not(:disabled) {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.2);
}
.pager-btn:disabled {
  opacity: 0.35;
  cursor: default;
}
.pager-info {
  font-size: 11.5px;
  color: var(--text-3);
}

.state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 8px;
  padding: 60px 20px;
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
.btn-primary {
  margin-top: 8px;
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
.pd-toast {
  position: absolute;
  left: 50%;
  bottom: 16px;
  transform: translateX(-50%);
  max-width: 80%;
  padding: 8px 14px;
  border-radius: 10px;
  font-size: 12px;
  color: var(--text);
  background: rgba(15, 19, 28, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(16px);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translate(-50%, 6px);
}
.filter-row {
  margin-top: 10px;
  display: flex;
  justify-content: flex-end;
}

.pd-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 14px;
  padding: 0 28px;
}
.pd-chip {
  height: 27px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(255, 255, 255, 0.035);
  color: var(--text-2);
  font-size: 11px;
  cursor: pointer;
}
.pd-chip.active {
  border-color: rgba(138, 180, 255, 0.45);
  background: rgba(138, 180, 255, 0.16);
  color: var(--accent-strong);
  font-weight: 600;
}
.pd-sep {
  width: 1px;
  height: 16px;
  margin: 0 4px;
  background: rgba(255, 255, 255, 0.1);
}
.pd-prefix {
  font-size: 10.5px;
  color: var(--text-3);
}
</style>
