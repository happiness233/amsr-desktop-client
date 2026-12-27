<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { PlaylistItem } from '../../../shared/types'
import { ICONS } from '../icons'

const props = withDefaults(
  defineProps<{
    open: boolean
    title: string
    playlists: PlaylistItem[]
    busy?: boolean
    confirmLabel?: string
  }>(),
  { busy: false, confirmLabel: '确定' }
)
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'confirm', ids: string[]): void
}>()

const keyword = ref('')
const picked = ref<string[]>([])

watch(
  () => props.open,
  (open) => {
    if (!open) return
    keyword.value = ''
    picked.value = []
  }
)

const shown = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  const list = kw
    ? props.playlists.filter((p) => (p.name || '').toLowerCase().includes(kw))
    : props.playlists
  return list.slice(0, 200)
})

function toggle(id: string): void {
  const i = picked.value.indexOf(id)
  if (i >= 0) picked.value.splice(i, 1)
  else picked.value.push(id)
}

function toggleAll(): void {
  if (picked.value.length === shown.value.length) picked.value = []
  else picked.value = shown.value.map((p) => p.id)
}
</script>

<template>
  <Transition name="picker">
    <div v-if="open" class="picker-mask" @click.self="emit('close')">
      <div class="picker-modal" role="dialog" aria-modal="true">
        <div class="picker-head">
          <div>
            <div class="picker-title">{{ title }}</div>
            <div class="picker-sub">已选 {{ picked.length }} 个播放列表</div>
          </div>
          <button type="button" class="picker-x" title="关闭" @click="emit('close')">
            <span v-html="ICONS.closeX"></span>
          </button>
        </div>
        <div class="picker-search">
          <input
            v-model="keyword"
            type="text"
            placeholder="搜索播放列表名称…"
            spellcheck="false"
          />
          <button type="button" class="picker-all" @click="toggleAll">
            {{ picked.length === shown.length && shown.length > 0 ? '取消全选' : '全选' }}
          </button>
        </div>
        <div class="picker-list">
          <div v-if="shown.length === 0" class="picker-empty">没有匹配的播放列表</div>
          <button
            v-for="p in shown"
            :key="p.id"
            type="button"
            class="picker-item"
            :class="{ on: picked.includes(p.id) }"
            @click="toggle(p.id)"
          >
            <span class="box">{{ picked.includes(p.id) ? '✓' : '' }}</span>
            <span class="nm">{{ p.name }}</span>
            <span class="cnt">{{ p.worksCount }} 部</span>
          </button>
        </div>
        <div class="picker-foot">
          <button type="button" class="btn-ghost" @click="emit('close')">取消</button>
          <button
            type="button"
            class="btn-primary"
            :disabled="busy || picked.length === 0"
            @click="emit('confirm', [...picked])"
          >
            {{ busy ? '处理中…' : confirmLabel }}
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.picker-mask {
  position: fixed;
  inset: 0;
  z-index: 72;
  display: grid;
  place-items: center;
  padding: 30px;
  background: rgba(4, 6, 10, 0.66);
  backdrop-filter: blur(6px);
}
.picker-modal {
  width: min(460px, 100%);
  max-height: min(620px, 86vh);
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(14, 18, 28, 0.97);
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.6);
  overflow: hidden;
}
.picker-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 15px 18px 11px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}
.picker-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
}
.picker-sub {
  margin-top: 4px;
  font-size: 11px;
  color: var(--text-3);
}
.picker-x {
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-3);
  cursor: pointer;
}
.picker-x :deep(svg) {
  width: 12px;
  height: 12px;
}
.picker-search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px 6px;
}
.picker-search input {
  flex: 1;
  height: 32px;
  padding: 0 11px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text);
  font-size: 12px;
  outline: none;
}
.picker-all {
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: transparent;
  color: var(--text-2);
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
}
.picker-list {
  flex: 1;
  min-height: 120px;
  overflow-y: auto;
  padding: 6px 12px 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.picker-empty {
  padding: 30px 0;
  text-align: center;
  font-size: 12px;
  color: var(--text-3);
}
.picker-item {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 36px;
  padding: 0 10px;
  border-radius: 9px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.picker-item:hover {
  background: rgba(255, 255, 255, 0.05);
}
.picker-item.on {
  border-color: rgba(138, 180, 255, 0.4);
  background: rgba(138, 180, 255, 0.1);
  color: var(--text);
}
.box {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  display: inline-grid;
  place-items: center;
  font-size: 10px;
  color: var(--accent-strong);
}
.picker-item.on .box {
  border-color: var(--accent);
  background: rgba(138, 180, 255, 0.25);
}
.nm {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cnt {
  flex: 0 0 auto;
  font-size: 10.5px;
  color: var(--text-3);
}
.picker-foot {
  display: flex;
  justify-content: flex-end;
  gap: 9px;
  padding: 12px 16px 14px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}
.btn-ghost,
.btn-primary {
  height: 32px;
  padding: 0 13px;
  border-radius: 8px;
  font-size: 11.5px;
  cursor: pointer;
}
.btn-ghost {
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: transparent;
  color: var(--text-2);
}
.btn-primary {
  border: 0;
  background: var(--accent);
  color: var(--accent-ink);
  font-weight: 600;
}
.btn-primary:disabled {
  opacity: 0.5;
  cursor: default;
}
.picker-enter-active,
.picker-leave-active {
  transition: opacity 0.15s;
}
.picker-enter-from,
.picker-leave-to {
  opacity: 0;
}
</style>
