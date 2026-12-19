<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { LocalLibraryData, LocalLibraryGroup, TrackGroup } from '../../../shared/types'
import { ICONS } from '../icons'
import { usePlayer } from '../composables/usePlayer'
import { useSession } from '../composables/useSession'

const emit = defineEmits<{ (e: 'navigate', key: string): void }>()
const player = usePlayer()
const { state: session } = useSession()

const data = ref<LocalLibraryData | null>(null)
const loading = ref(false)
const keyword = ref('')
const error = ref('')

const groups = computed(() => data.value?.groups ?? [])
const filtered = computed(() => {
  const k = keyword.value.trim().toLowerCase()
  if (!k) return groups.value
  return groups.value.filter(
    (g) =>
      g.label.toLowerCase().includes(k) ||
      g.work.rj.toLowerCase().includes(k) ||
      g.tracks.some((t) => t.title.toLowerCase().includes(k))
  )
})
const countText = computed(() => {
  if (loading.value || !data.value) return ''
  return `${data.value.groups.length} 个作品 · ${data.value.totalFiles} 个音频`
})

async function load(): Promise<void> {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const res = await window.api.localLibrary.list()
    if (res.ok && res.data) data.value = res.data
    else {
      data.value = null
      error.value = res.message || '扫描本地曲库失败'
    }
  } catch (e) {
    data.value = null
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

function playGroup(group: LocalLibraryGroup): void {
  const work = JSON.parse(JSON.stringify(group.work)) as LocalLibraryGroup['work']
  const trackGroup: TrackGroup = {
    key: group.path,
    label: group.label,
    tracks: group.tracks
  }
  player.playWork(work, trackGroup, 0)
}

function displayLabel(group: LocalLibraryGroup): string {
  return session.nonPrivate ? '作品已隐藏' : group.label
}
function displayTrack(title: string): string {
  return session.nonPrivate ? '音轨已隐藏' : title
}

onMounted(() => void load())
</script>

<template>
  <div class="library">
    <div class="topbar">
      <div class="title-chip">
        <span class="ico" v-html="ICONS.library"></span>
        <span>本地曲库</span>
      </div>
      <button type="button" class="icon-btn" title="重新扫描" :disabled="loading" @click="load">
        <span v-html="ICONS.refresh"></span>
      </button>
    </div>

    <div class="scroll">
      <div class="page-head">
        <div>
          <h1>本地曲库</h1>
          <p>扫描下载目录里的音频文件，按文件夹分组，无需联网即可直接播放。</p>
        </div>
        <div class="total">{{ countText }}</div>
      </div>

      <div v-if="data?.root" class="root-line">
        <span>扫描目录</span>
        <code :title="data.root">{{ data.root }}</code>
      </div>

      <div v-if="groups.length > 0" class="toolbar">
        <div class="filter">
          <span class="filter-ico" v-html="ICONS.search"></span>
          <input
            v-model="keyword"
            type="text"
            placeholder="搜索作品名、RJ 号或音轨文件名…"
            spellcheck="false"
          />
          <button v-if="keyword" type="button" class="filter-clear" @click="keyword = ''">
            <span v-html="ICONS.closeX"></span>
          </button>
        </div>
      </div>

      <div v-if="loading" class="state">正在扫描本地音频…</div>
      <div v-else-if="error" class="state err">
        <div class="state-title">扫描失败</div>
        <div class="state-msg">{{ error }}</div>
        <button type="button" class="btn-primary" @click="load">重试</button>
      </div>
      <div v-else-if="!data?.exists" class="state">
        <div class="state-title">还没有配置下载目录</div>
        <div class="state-msg">在「下载」页设置保存目录后，这里会自动列出已下载的音频。</div>
        <button type="button" class="btn-primary" @click="emit('navigate', 'downloads')">
          去设置下载目录
        </button>
      </div>
      <div v-else-if="groups.length === 0" class="state">
        <div class="state-title">没有找到音频文件</div>
        <div class="state-msg">下载目录里没有常见的音频格式，或文件在更深的目录中。</div>
        <button type="button" class="btn-ghost" @click="load">重新扫描</button>
      </div>
      <div v-else-if="filtered.length === 0" class="state">
        <div class="state-title">没有匹配的作品</div>
        <div class="state-msg">换个关键词试试。</div>
      </div>
      <div v-else class="grid">
        <article
          v-for="group in filtered"
          :key="group.path"
          class="lib-card"
          :title="session.nonPrivate ? '非私人模式已隐藏' : group.path"
          @click="playGroup(group)"
        >
          <div class="lib-top">
            <span class="rj">{{ session.nonPrivate ? '编号已隐藏' : group.work.rj || '本地' }}</span>
            <span class="count">{{ group.tracks.length }} 轨</span>
          </div>
          <div class="lib-name">{{ displayLabel(group) }}</div>
          <div class="lib-files">
            <span v-for="t in group.tracks.slice(0, 3)" :key="t.key" class="file-chip">
              {{ displayTrack(t.title) }}
            </span>
            <span v-if="group.tracks.length > 3" class="file-more">
              +{{ group.tracks.length - 3 }}
            </span>
          </div>
          <div class="lib-foot">
            <span>点击播放全部</span>
            <span class="play-hint">播放 →</span>
          </div>
        </article>
      </div>
    </div>
  </div>
</template>

<style scoped>
.library {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.topbar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 16px 28px 8px;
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
.icon-btn {
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-2);
  cursor: pointer;
}
.scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 28px 24px;
}
.page-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
}
.page-head h1 {
  margin: 0;
  font-size: 26px;
  font-weight: 650;
}
.page-head p {
  margin: 6px 0 0;
  font-size: 12.5px;
  color: var(--text-3);
  line-height: 1.7;
}
.total {
  font-size: 11.5px;
  color: var(--text-3);
  white-space: nowrap;
}
.root-line {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 14px;
  font-size: 11.5px;
  color: var(--text-3);
}
.root-line code {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-2);
}
.toolbar {
  margin-top: 16px;
}
.filter {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 38px;
  max-width: 460px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.035);
}
.filter-ico {
  display: inline-flex;
  color: var(--text-3);
}
.filter input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-size: 12.5px;
}
.filter-clear {
  border: 0;
  background: transparent;
  color: var(--text-3);
  display: inline-flex;
  cursor: pointer;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: 14px;
  margin-top: 16px;
}
.lib-card {
  padding: 14px 15px 12px;
  border-radius: var(--radius-md);
  border: 1px solid rgba(255, 255, 255, 0.075);
  background: linear-gradient(160deg, rgba(255, 255, 255, 0.055), rgba(255, 255, 255, 0.022));
  cursor: pointer;
  transition: transform 0.16s, border-color 0.16s;
}
.lib-card:hover {
  transform: translateY(-2px);
  border-color: rgba(138, 180, 255, 0.35);
}
.lib-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.rj {
  font-family: ui-monospace, Consolas, monospace;
  font-size: 11px;
  color: var(--accent-strong);
}
.count {
  font-size: 10.5px;
  color: var(--text-3);
}
.lib-name {
  margin-top: 9px;
  font-size: 13px;
  font-weight: 550;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.lib-files {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 9px;
  min-height: 22px;
}
.file-chip {
  max-width: 100%;
  font-size: 10.5px;
  color: var(--text-2);
  background: rgba(255, 255, 255, 0.05);
  border-radius: 5px;
  padding: 2px 6px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.file-more {
  font-size: 10.5px;
  color: var(--text-3);
  padding: 2px 4px;
}
.lib-foot {
  display: flex;
  justify-content: space-between;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.05);
  font-size: 10.5px;
  color: var(--text-3);
}
.play-hint {
  color: var(--accent-strong);
}
.state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 70px 24px;
  text-align: center;
  color: var(--text-3);
  font-size: 12px;
}
.state.err {
  color: #ff9ea2;
}
.state-title {
  font-size: 14px;
  color: var(--text);
}
.state-msg {
  max-width: 440px;
  line-height: 1.7;
}
.btn-primary,
.btn-ghost {
  height: 34px;
  padding: 0 15px;
  border-radius: 9px;
  font-size: 12px;
  cursor: pointer;
}
.btn-primary {
  border: 0;
  background: var(--accent);
  color: var(--accent-ink);
}
.btn-ghost {
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: transparent;
  color: var(--text-2);
}
</style>
