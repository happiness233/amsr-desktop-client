<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import type { PlaylistItem } from '../../../shared/types'
import { ICONS } from '../icons'
import { useSession } from '../composables/useSession'
import { hostEpoch, onHostChanged } from '../composables/useHostChange'
import PlaylistFormModal from '../components/PlaylistFormModal.vue'
import NetworkErrorHint from '../components/NetworkErrorHint.vue'

const emit = defineEmits<{
  (e: 'navigate', key: string): void
  (e: 'open', playlist: PlaylistItem): void
}>()
const { state } = useSession()

const sortOptions = [
  { key: 'updated_desc', label: '最近更新' },
  { key: 'created_desc', label: '最近创建' },
  { key: 'works_desc', label: '作品最多' },
  { key: 'name_asc', label: '名称 A→Z' }
] as const

type SortKey = (typeof sortOptions)[number]['key']

const playlists = ref<PlaylistItem[]>([])
const total = ref(0)
const loading = ref(false)
const error = ref('')
const keyword = ref('')
const activeSort = ref<SortKey>('updated_desc')
const broken = reactive<Record<string, boolean>>({})
const toast = ref('')
let toastTimer: ReturnType<typeof setTimeout> | undefined

function displayName(p: PlaylistItem): string {
  if (p.name === '__SYS_PLAYLIST_LIKED') return '我喜欢的'
  if (p.name === '__SYS_PLAYLIST_MARKED') return '我标记的'
  return p.name
}

const filtered = computed(() => {
  const k = keyword.value.trim().toLowerCase()
  const list = playlists.value.filter(
    (p) =>
      !k ||
      displayName(p).toLowerCase().includes(k) ||
      p.name.toLowerCase().includes(k) ||
      p.description.toLowerCase().includes(k)
  )
  const arr = [...list]
  switch (activeSort.value) {
    case 'updated_desc':
      arr.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      break
    case 'created_desc':
      arr.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      break
    case 'works_desc':
      arr.sort((a, b) => b.worksCount - a.worksCount)
      break
    case 'name_asc':
      arr.sort((a, b) => displayName(a).localeCompare(displayName(b), 'zh-CN'))
      break
  }
  return arr
})

const countText = computed(() => {
  if (keyword.value.trim()) return `筛选 ${filtered.value.length} / 共 ${total.value} 个`
  return total.value > 0 ? `共 ${total.value} 个 · 已全部加载` : ''
})

const sortLabel = computed(
  () => sortOptions.find((s) => s.key === activeSort.value)?.label ?? ''
)

let pendingHostReload = false
let stopHostChanged: (() => void) | null = null

async function load(): Promise<void> {
  if (loading.value) return
  const startEpoch = hostEpoch()
  loading.value = true
  error.value = ''
  for (const k of Object.keys(broken)) delete broken[k]
  try {
    const res = await window.api.playlists.list()
    if (startEpoch !== hostEpoch()) return
    if (res.ok && res.data) {
      playlists.value = res.data.playlists
      total.value = res.data.totalCount
    } else {
      playlists.value = []
      total.value = 0
      error.value = res.message || '加载播放列表失败'
    }
  } catch (e) {
    if (startEpoch !== hostEpoch()) return
    playlists.value = []
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
    if (pendingHostReload) {
      pendingHostReload = false
      void load()
    }
  }
}

/** 切换域名后保留筛选 / 排序原地刷新播放列表 */
function onHostChangeReload(): void {
  if (loading.value) {
    pendingHostReload = true
    return
  }
  void load()
}

function markBroken(id: string): void {
  broken[id] = true
}

function fmtDate(s: string): string {
  return s ? s.slice(0, 10) : '—'
}

function openPlaylist(p: PlaylistItem): void {
  emit('open', p)
}

/* ---------- 新建 ---------- */
const showCreate = ref(false)
const creating = ref(false)
const createError = ref('')

function openCreate(): void {
  createError.value = ''
  showCreate.value = true
}

async function submitCreate(payload: {
  name: string
  description: string
  privacy: number
}): Promise<void> {
  creating.value = true
  createError.value = ''
  try {
    const res = await window.api.playlist.create({ ...payload, works: [] })
    if (res.ok) {
      showCreate.value = false
      toast.value = '已创建播放列表'
      if (toastTimer) clearTimeout(toastTimer)
      toastTimer = setTimeout(() => {
        toast.value = ''
      }, 2200)
      await load()
    } else {
      createError.value = res.message || '创建失败'
    }
  } catch (e) {
    createError.value = e instanceof Error ? e.message : String(e)
  } finally {
    creating.value = false
  }
}

onMounted(() => {
  void load()
  stopHostChanged = onHostChanged(onHostChangeReload)
})

onBeforeUnmount(() => {
  stopHostChanged?.()
  stopHostChanged = null
})
</script>

<template>
  <div class="playlists">
    <div class="topbar">
      <div class="filter">
        <span class="filter-ico" v-html="ICONS.search"></span>
        <input
          v-model="keyword"
          type="text"
          placeholder="搜索播放列表名称 / 简介…"
          spellcheck="false"
          aria-label="搜索播放列表"
        />
        <button
          v-if="keyword"
          type="button"
          class="filter-clear"
          title="清空搜索"
          v-html="ICONS.closeX"
          @click="keyword = ''"
        ></button>
      </div>
      <div class="top-right">
        <button type="button" class="btn-new" @click="openCreate">＋ 新建播放列表</button>
        <span class="chip-ghost">
          <i :class="{ off: !state.loggedIn }"></i>
          {{ state.loggedIn ? '已登录' : '未登录' }}
        </span>
        <button type="button" class="icon-btn" title="刷新" :disabled="loading" @click="load">
          <span v-html="ICONS.refresh"></span>
        </button>
      </div>
    </div>

    <div class="scroll">
      <div class="page-head">
        <div>
          <h1>播放列表</h1>
          <p>当前账号下的全部播放列表，逐页拉取直到取完，不限制数量。</p>
        </div>
        <div class="total">{{ countText }}</div>
      </div>

      <div class="sort-row">
        <span class="sort-label">
          <span class="sort-ico" v-html="ICONS.sort"></span>
          排序
        </span>
        <button
          v-for="s in sortOptions"
          :key="s.key"
          type="button"
          class="sort-chip"
          :class="{ active: activeSort === s.key }"
          @click="activeSort = s.key"
        >
          {{ s.label }}
        </button>
        <span class="sort-current">当前：{{ sortLabel }}</span>
      </div>

      <!-- 加载中 -->
      <div v-if="loading" class="grid" aria-hidden="true">
        <div v-for="i in 10" :key="i" class="pl-card skeleton">
          <div class="pl-cover sk-cover"></div>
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
          <button type="button" class="btn-primary" @click="load">重试</button>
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
      <div v-else-if="filtered.length === 0" class="state">
        <span class="state-ico" v-html="ICONS.playlists"></span>
        <div class="state-title">{{ keyword.trim() ? '没有匹配的播放列表' : '还没有播放列表' }}</div>
        <div class="state-msg">
          {{ keyword.trim() ? '换个关键词试试。' : '在网站上创建播放列表后，刷新这里就能看到。' }}
        </div>
      </div>

      <!-- 播放列表网格 -->
      <div v-else class="grid">
        <article
          v-for="p in filtered"
          :key="p.id"
          class="pl-card"
          :title="
            state.nonPrivate
              ? '非私人模式：已隐藏封面、标签与名称'
              : displayName(p)
          "
          @click="openPlaylist(p)"
        >
          <div class="pl-cover" :class="{ masked: state.nonPrivate }">
            <template v-if="state.nonPrivate">
              <div class="masked-tile">
                <span v-html="ICONS.eyeOff"></span>
                <em>封面已隐藏</em>
              </div>
            </template>
            <template v-else>
              <img
                v-if="p.cover && !broken[p.id]"
                :src="p.cover"
                alt=""
                loading="lazy"
                referrerpolicy="no-referrer"
                @error="markBroken(p.id)"
              />
              <div v-else class="pl-fallback">{{ p.name.slice(0, 1) }}</div>
            </template>
            <span
              v-if="!state.nonPrivate && (p.name.startsWith('__SYS_PLAYLIST') || p.privacy !== 0)"
              class="pl-badge top"
            >
              {{ p.name.startsWith('__SYS_PLAYLIST') ? '系统' : '私密' }}
            </span>
            <span class="pl-badge bottom">{{ p.worksCount }} 部</span>
          </div>
          <div class="pl-info">
            <div class="pl-name" :class="{ masked: state.nonPrivate }">
              {{ state.nonPrivate ? '名称已隐藏' : displayName(p) }}
            </div>
            <div class="pl-sub">更新于 {{ fmtDate(p.updatedAt) }}</div>
          </div>
        </article>
      </div>
    </div>

    <PlaylistFormModal
      :open="showCreate"
      mode="create"
      :submitting="creating"
      :error="createError"
      @close="showCreate = false"
      @submit="submitCreate"
    />

    <transition name="toast">
      <div v-if="toast" class="toast">{{ toast }}</div>
    </transition>
  </div>
</template>

<style scoped>
.playlists {
  position: relative;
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
.filter {
  flex: 0 1 430px;
  display: flex;
  align-items: center;
  gap: 9px;
  height: 38px;
  padding: 0 10px 0 14px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(255, 255, 255, 0.07);
  transition: border-color 0.15s, background 0.15s;
}
.filter:focus-within {
  border-color: rgba(138, 180, 255, 0.45);
  background: rgba(255, 255, 255, 0.065);
}
.filter-ico {
  display: inline-flex;
  color: var(--text-3);
  flex: 0 0 auto;
}
.filter input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  background: transparent;
  outline: none;
  color: var(--text);
  font-size: 12.5px;
  font-family: inherit;
}
.filter input::placeholder {
  color: var(--text-3);
}
.filter-clear {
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
  transition: background 0.15s, color 0.15s;
}
.filter-clear:hover {
  background: rgba(255, 255, 255, 0.15);
  color: var(--text);
}
.top-right {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
}
.btn-new {
  height: 32px;
  padding: 0 14px;
  border: 0;
  border-radius: 999px;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s;
}
.btn-new:hover {
  background: var(--accent-strong);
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
  gap: 16px;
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
.sort-current {
  margin-left: 4px;
  font-size: 11px;
  color: var(--text-3);
}

.grid {
  margin-top: 18px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(176px, 1fr));
  gap: 18px;
}

.pl-card {
  min-width: 0;
  cursor: pointer;
}
.pl-cover {
  position: relative;
  aspect-ratio: 1 / 1;
  border-radius: var(--radius-md);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: linear-gradient(150deg, #1d2a44, #0c1220);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.35);
  transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 0.22s, border-color 0.22s;
}
.pl-card:hover .pl-cover {
  transform: translateY(-4px);
  box-shadow: 0 18px 38px rgba(0, 0, 0, 0.5);
  border-color: rgba(255, 255, 255, 0.16);
}
.pl-cover img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.pl-card:hover .pl-cover img {
  transform: scale(1.05);
}
.pl-cover::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0) 55%, rgba(0, 0, 0, 0.5) 100%);
}
.pl-fallback {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 64px;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.75);
}
.pl-badge {
  position: absolute;
  z-index: 2;
  font-size: 10px;
  line-height: 1;
  padding: 5px 7px;
  border-radius: 6px;
  color: rgba(255, 255, 255, 0.9);
  background: rgba(8, 10, 16, 0.55);
  border: 1px solid rgba(255, 255, 255, 0.1);
  backdrop-filter: blur(8px);
}
.pl-badge.top {
  top: 9px;
  right: 9px;
}
.pl-badge.bottom {
  bottom: 9px;
  left: 9px;
}

/* 非私人模式：遮蔽态 */
.pl-cover.masked {
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.05), rgba(255, 255, 255, 0.02));
  border-style: dashed;
  border-color: rgba(255, 255, 255, 0.13);
  box-shadow: none;
}
.pl-cover.masked::after {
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

.pl-info {
  padding: 9px 2px 0;
}
.pl-name {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pl-name.masked {
  color: var(--text-3);
  letter-spacing: 0.6px;
  font-weight: 400;
}
.pl-sub {
  margin-top: 4px;
  font-size: 11px;
  color: var(--text-3);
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
  width: 82%;
}
.sk-line.w2 {
  width: 48%;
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

/* 状态 */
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

.toast {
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
</style>
