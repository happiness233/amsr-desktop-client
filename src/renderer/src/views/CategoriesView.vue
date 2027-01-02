<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import type { CategoryItem, CategoryKind } from '../../../shared/types'
import { ICONS } from '../icons'
import { useSession } from '../composables/useSession'
import { hostEpoch, onHostChanged } from '../composables/useHostChange'
import NetworkErrorHint from '../components/NetworkErrorHint.vue'

const emit = defineEmits<{ (e: 'search', keyword: string): void }>()
const { state: session } = useSession()

const tabs: { key: CategoryKind; label: string; prefix: string; noun: string }[] = [
  { key: 'tags', label: '标签', prefix: '$标签:', noun: '标签' },
  { key: 'circles', label: '社团', prefix: '$社团:', noun: '社团' },
  { key: 'vas', label: '声优', prefix: '$声优:', noun: '声优' }
]

const active = ref<CategoryKind>('tags')
const caches = reactive<Record<string, CategoryItem[] | undefined>>({})
const loading = ref(false)
const error = ref('')
const keyword = ref('')
const sortMode = ref<'count' | 'name'>('count')
const PIN_KEY = 'favCategories'
function loadPins(): Record<string, string[]> {
  try {
    const raw = window.api.ui.getState<Record<string, string[]>>(PIN_KEY)
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  } catch {
    return {}
  }
}
const pins = ref<Record<string, string[]>>(loadPins())
function isPinned(item: CategoryItem): boolean {
  return (pins.value[active.value] ?? []).includes(item.name)
}
function togglePin(item: CategoryItem): void {
  const kind = active.value
  const list = pins.value[kind] ?? []
  const next = list.includes(item.name)
    ? list.filter((x) => x !== item.name)
    : [item.name, ...list].slice(0, 60)
  pins.value = { ...pins.value, [kind]: next }
  try {
    window.api.ui.setState(PIN_KEY, pins.value)
  } catch {
    // 忽略
  }
}

const activeTab = computed(() => tabs.find((t) => t.key === active.value) ?? tabs[0])

async function load(kind: CategoryKind, force = false): Promise<void> {
  if (caches[kind] && !force) return
  const startEpoch = hostEpoch()
  loading.value = true
  error.value = ''
  try {
    const res = await window.api.categories.list(kind)
    if (startEpoch !== hostEpoch()) return
    if (res.ok && res.data) {
      caches[kind] = res.data
    } else {
      error.value = res.message || '加载失败'
    }
  } catch (e) {
    if (startEpoch !== hostEpoch()) return
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

function switchTab(kind: CategoryKind): void {
  if (active.value === kind) return
  active.value = kind
  keyword.value = ''
  void load(kind)
}

const allItems = computed<CategoryItem[]>(() => caches[active.value] ?? [])

const filtered = computed<CategoryItem[]>(() => {
  const kw = keyword.value.trim().toLowerCase()
  const base = kw
    ? allItems.value.filter((i) => i.name.toLowerCase().includes(kw))
    : allItems.value
  const pinned = new Set(pins.value[active.value] ?? [])
  const sorted = [...base].sort((a, b) => {
    const pa = pinned.has(a.name) ? 1 : 0
    const pb = pinned.has(b.name) ? 1 : 0
    if (pa !== pb) return pb - pa
    if (sortMode.value === 'name') return a.name.localeCompare(b.name, 'zh-CN')
    return b.count - a.count || a.name.localeCompare(b.name, 'zh-CN')
  })
  return sorted.slice(0, 300)
})

const pinnedCount = computed(() => (pins.value[active.value] ?? []).length)

function choose(item: CategoryItem): void {
  emit('search', `${activeTab.value.prefix}${item.name}$`)
}

let stopHostChanged: (() => void) | null = null
onMounted(() => {
  void load(active.value)
  stopHostChanged = onHostChanged(() => {
    // 切换域名后清空分类缓存，保留当前标签 / 搜索词 / 置顶原地重新加载
    for (const k of Object.keys(caches)) delete caches[k]
    void load(active.value, true)
  })
})
onBeforeUnmount(() => {
  stopHostChanged?.()
  stopHostChanged = null
})
</script>

<template>
  <div class="cats">
    <div class="topbar">
      <div class="tabs">
        <button
          v-for="t in tabs"
          :key="t.key"
          type="button"
          class="tab"
          :class="{ active: active === t.key }"
          @click="switchTab(t.key)"
        >
          {{ t.label }}
        </button>
      </div>
      <div class="filter">
        <span class="filter-ico" v-html="ICONS.search"></span>
        <input v-model="keyword" type="text" :placeholder="`筛选${activeTab.noun}…`" spellcheck="false" />
        <button
          v-if="keyword"
          type="button"
          class="filter-clear"
          title="清空"
          v-html="ICONS.closeX"
          @click="keyword = ''"
        ></button>
      </div>
      <button
        type="button"
        class="sort-toggle"
        :title="sortMode === 'count' ? '当前按作品数排序，点击切换按名称' : '当前按名称排序，点击切换按作品数'"
        @click="sortMode = sortMode === 'count' ? 'name' : 'count'"
      >
        {{ sortMode === 'count' ? '按数量' : '按名称' }}
      </button>
      <button
        type="button"
        class="icon-btn"
        title="刷新"
        :disabled="loading"
        @click="load(active, true)"
      >
        <span v-html="ICONS.refresh"></span>
      </button>
    </div>

    <div class="scroll">
      <div class="page-head">
        <div>
          <h1>分类标签</h1>
          <p>选择一个{{ activeTab.noun }}，查看该{{ activeTab.noun }}下的所有作品。</p>
        </div>
        <div class="total">
          {{ !session.nonPrivate && allItems.length ? `共 ${allItems.length.toLocaleString('zh-CN')} 个${activeTab.noun}` : '' }}
        </div>
      </div>

      <!-- 非私人模式全局屏蔽 -->
      <div v-if="session.nonPrivate" class="state">
        <span class="state-ico" v-html="ICONS.eyeOff"></span>
        <div class="state-title">非私人模式已开启</div>
        <div class="state-msg">{{ activeTab.noun }}与名称已隐藏，关闭后即可查看。</div>
      </div>

      <!-- 加载中 -->
      <div v-else-if="loading" class="grid" aria-hidden="true">
        <div v-for="i in 18" :key="i" class="cat-item sk"></div>
      </div>

      <!-- 错误 -->
      <div v-else-if="error" class="state">
        <span class="state-ico" v-html="ICONS.alert"></span>
        <div class="state-title">加载失败</div>
        <div class="state-msg">{{ error }}</div>
        <NetworkErrorHint />
        <button type="button" class="btn-primary" @click="load(active, true)">重试</button>
      </div>

      <!-- 空 -->
      <div v-else-if="filtered.length === 0" class="state">
        <span class="state-ico" v-html="ICONS.search"></span>
        <div class="state-title">没有匹配的{{ activeTab.noun }}</div>
        <div class="state-msg">换个关键词试试。</div>
      </div>

      <!-- 分类列表 -->
      <template v-else>
        <div class="grid">
          <div
            v-for="item in filtered"
            :key="item.id || item.name"
            class="cat-item"
            :class="{ pinned: isPinned(item) }"
            role="button"
            tabindex="0"
            :title="item.name"
            @click="choose(item)"
            @keyup.enter="choose(item)"
          >
            <span
              class="pin"
              :class="{ on: isPinned(item) }"
              :title="isPinned(item) ? '取消置顶' : '置顶为常用'"
              @click.stop="togglePin(item)"
              >★</span
            >
            <span class="cat-name">{{ item.name }}</span>
            <span class="cat-count">{{ item.count }}</span>
          </div>
        </div>
        <div v-if="allItems.length > 300 || pinnedCount > 0" class="limit-hint">
          <template v-if="allItems.length > 300">共 {{ allItems.length.toLocaleString('zh-CN') }} 项，仅显示前 300 项，输入关键词可缩小范围</template>
          <template v-if="pinnedCount > 0"> · 已置顶 {{ pinnedCount }} 项（点 ★ 置顶常用项）</template>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.cats {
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
.tabs {
  display: inline-flex;
  padding: 3px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.07);
}
.tab {
  height: 30px;
  padding: 0 16px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s;
}
.tab:hover {
  color: var(--text);
}
.tab.active {
  background: var(--accent);
  color: var(--accent-ink);
  font-weight: 600;
}
.filter {
  flex: 0 1 320px;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 10px 0 13px;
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
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 50%;
  display: inline-grid;
  place-items: center;
  background: rgba(255, 255, 255, 0.08);
  color: var(--text-2);
  cursor: pointer;
}
.icon-btn {
  margin-left: auto;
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
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 10px;
}
.cat-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  height: 42px;
  padding: 0 14px;
  border-radius: 11px;
  border: 1px solid rgba(255, 255, 255, 0.07);
  background: rgba(255, 255, 255, 0.035);
  color: var(--text-2);
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
  transition: all 0.15s;
  min-width: 0;
}
.cat-item:hover {
  color: var(--text);
  border-color: rgba(138, 180, 255, 0.4);
  background: rgba(138, 180, 255, 0.08);
}
.cat-name {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cat-count {
  flex: 0 0 auto;
  font-size: 10.5px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.cat-item.sk {
  cursor: default;
  background: rgba(255, 255, 255, 0.05);
  border-color: rgba(255, 255, 255, 0.04);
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
.limit-hint {
  text-align: center;
  padding: 16px 0 4px;
  font-size: 11px;
  color: var(--text-3);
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

.sort-toggle {
  height: 28px;
  margin-left: auto;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: transparent;
  color: var(--text-2);
  font-size: 11px;
  cursor: pointer;
}
.sort-toggle + .icon-btn {
  margin-left: 0;
}
.cat-item {
  cursor: pointer;
}
.cat-item.pinned {
  border-color: rgba(255, 190, 100, 0.35);
  background: rgba(255, 190, 100, 0.06);
}
.pin {
  flex: 0 0 auto;
  font-size: 12px;
  color: rgba(255, 255, 255, 0.14);
  cursor: pointer;
  line-height: 1;
}
.pin:hover {
  color: #ffd28a;
}
.pin.on {
  color: #ffbe64;
}
</style>
