<script setup lang="ts">
import { ref } from 'vue'
import { ICONS } from '../icons'
import { useSession } from '../composables/useSession'
import type { TabState, TabType } from '../tabs'

const props = defineProps<{
  tabs: TabState[]
  activeId: string
}>()
const emit = defineEmits<{
  (e: 'select', id: string): void
  (e: 'close', id: string): void
}>()

const { state: session } = useSession()
const barEl = ref<HTMLElement | null>(null)

const TAB_ICONS: Record<TabType, string> = {
  discover: ICONS.discover,
  search: ICONS.search,
  tags: ICONS.tags,
  star: ICONS.star,
  playlists: ICONS.playlists,
  'playlist-detail': ICONS.playlists,
  history: ICONS.history,
  subtitles: ICONS.subtitles,
  downloads: ICONS.downloads,
  'local-library': ICONS.library,
  stats: ICONS.stats,
  settings: ICONS.settings,
  detail: ICONS.music,
  nowplaying: ICONS.play
}

function displayTitle(tab: TabState): string {
  if (session.nonPrivate) {
    if (tab.type === 'detail' || tab.type === 'playlist-detail') return '名称已隐藏'
    if (tab.type === 'search' && tab.searchSeed) return '搜索（已隐藏）'
  }
  return tab.title || '页面'
}

function iconOf(tab: TabState): string {
  return TAB_ICONS[tab.type] ?? ICONS.music
}

function onWheel(e: WheelEvent): void {
  const el = barEl.value
  if (!el) return
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
    el.scrollLeft += e.deltaY
    e.preventDefault()
  }
}
</script>

<template>
  <div
    ref="barEl"
    class="tabs-bar"
    role="tablist"
    aria-label="页面标签"
    @wheel="onWheel"
  >
    <div
      v-for="tab in props.tabs"
      :key="tab.id"
      class="tab"
      :class="{ active: tab.id === props.activeId }"
      role="tab"
      :aria-selected="tab.id === props.activeId"
      :title="displayTitle(tab)"
      @click="emit('select', tab.id)"
      @click.middle.prevent="emit('close', tab.id)"
    >
      <span class="tab-ico" v-html="iconOf(tab)"></span>
      <span class="tab-title">{{ displayTitle(tab) }}</span>
      <button
        type="button"
        class="tab-close"
        title="关闭标签"
        aria-label="关闭标签"
        @click.stop="emit('close', tab.id)"
      >
        <span v-html="ICONS.closeX"></span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.tabs-bar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 44px;
  padding: 0 14px 0 16px;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  border-bottom: 1px solid rgba(255, 255, 255, 0.055);
  background: rgba(8, 11, 18, 0.32);
  backdrop-filter: blur(18px);
}
.tabs-bar::-webkit-scrollbar {
  display: none;
}
.tab {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  max-width: 220px;
  padding: 0 6px 0 10px;
  border-radius: 9px;
  border: 1px solid transparent;
  color: var(--text-2);
  font-size: 11.5px;
  line-height: 1;
  cursor: pointer;
  user-select: none;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
}
.tab:hover {
  background: rgba(255, 255, 255, 0.05);
  color: var(--text);
}
.tab.active {
  background: rgba(138, 180, 255, 0.14);
  border-color: rgba(138, 180, 255, 0.3);
  color: var(--text);
  box-shadow: 0 0 0 1px rgba(138, 180, 255, 0.05) inset;
}
.tab-ico {
  display: inline-flex;
  flex: 0 0 auto;
  color: var(--text-3);
  opacity: 0.9;
}
.tab.active .tab-ico {
  color: var(--accent-strong);
}
.tab-ico :deep(svg) {
  width: 13px;
  height: 13px;
}
.tab-title {
  min-width: 0;
  max-width: 148px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tab-close {
  flex: 0 0 18px;
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--text-3);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  opacity: 0.55;
  transition: background 0.15s, color 0.15s, opacity 0.15s;
}
.tab:hover .tab-close,
.tab.active .tab-close {
  opacity: 1;
}
.tab-close:hover {
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
}
.tab-close :deep(svg) {
  width: 10px;
  height: 10px;
}
</style>
