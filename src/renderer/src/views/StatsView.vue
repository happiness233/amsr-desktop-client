<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { WorkItem } from '../../../shared/types'
import { ICONS } from '../icons'
import { clearPlayStats, getPlayStats, type PlayStatEntry } from '../composables/usePlayer'
import { useSession } from '../composables/useSession'

const { state: session } = useSession()
const stats = ref<Record<string, PlayStatEntry>>({})
const loading = ref(true)

interface RankItem {
  name: string
  count: number
}

function load(): void {
  loading.value = true
  stats.value = getPlayStats()
  loading.value = false
}

const entries = computed(() => Object.values(stats.value))
const totalPlays = computed(() => entries.value.reduce((n, e) => n + (e.count || 0), 0))
const uniqueWorks = computed(() => entries.value.length)
const mostPlayed = computed(() =>
  entries.value.slice().sort((a, b) => b.count - a.count).slice(0, 8)
)

function rankBy(field: (w: WorkItem) => string[]): RankItem[] {
  const map = new Map<string, number>()
  for (const entry of entries.value) {
    const names = Array.from(new Set(field(entry.work).filter(Boolean)))
    for (const name of names) map.set(name, (map.get(name) ?? 0) + entry.count)
  }
  return Array.from(map, ([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
}

const topCircles = computed(() => rankBy((w) => (w.circle ? [w.circle] : [])))
const topTags = computed(() => rankBy((w) => w.tags ?? []))
const topVas = computed(() => rankBy((w) => w.vas ?? []))

const months = computed(() => {
  const map = new Map<string, number>()
  for (const entry of entries.value) {
    for (const [month, count] of Object.entries(entry.months ?? {})) {
      map.set(month, (map.get(month) ?? 0) + Number(count || 0))
    }
  }
  return Array.from(map, ([month, count]) => ({ month, count }))
    .sort((a, b) => a.month.localeCompare(b.month))
    .slice(-12)
})
const maxMonth = computed(() => Math.max(1, ...months.value.map((m) => m.count)))

function display(name: string): string {
  return session.nonPrivate ? '已隐藏' : name
}

function clearStats(): void {
  if (!window.confirm('确定清空本机听歌统计吗？此操作不影响播放历史和收藏。')) return
  clearPlayStats()
  load()
}

onMounted(() => {
  load()
  window.addEventListener('happiear:stats-changed', load)
})
onBeforeUnmount(() => {
  window.removeEventListener('happiear:stats-changed', load)
})
</script>

<template>
  <div class="stats">
    <div class="topbar">
      <div class="title-chip">
        <span class="ico" v-html="ICONS.stats"></span>
        <span>听歌统计</span>
      </div>
      <button type="button" class="btn-ghost" @click="clearStats">清空统计</button>
    </div>

    <div class="scroll">
      <div class="page-head">
        <h1>听歌统计</h1>
        <p>基于本机播放记录统计，不上传服务器。切换作品播放时自动累加。</p>
      </div>

      <div class="summary">
        <div class="summary-card">
          <div class="sv">{{ totalPlays }}</div>
          <div class="sk">累计播放次数</div>
        </div>
        <div class="summary-card">
          <div class="sv">{{ uniqueWorks }}</div>
          <div class="sk">不同作品</div>
        </div>
        <div class="summary-card">
          <div class="sv">{{ topCircles[0] ? display(topCircles[0].name) : '—' }}</div>
          <div class="sk">最常听社团</div>
        </div>
      </div>

      <div v-if="loading" class="state">加载中…</div>
      <div v-else-if="totalPlays === 0" class="state">
        <div class="state-title">还没有统计数据</div>
        <div class="state-msg">播放任意作品后，这里会显示播放次数、社团、标签、声优和月份趋势。</div>
      </div>
      <div v-else class="grid">
        <section class="panel">
          <div class="panel-title">最常播放</div>
          <div v-for="(item, i) in mostPlayed" :key="item.work.id" class="rank-row">
            <span class="rank">{{ i + 1 }}</span>
            <span class="rank-name">{{ display(item.work.title) }}</span>
            <span class="rank-count">{{ item.count }} 次</span>
          </div>
        </section>

        <section class="panel">
          <div class="panel-title">社团 Top</div>
          <div v-for="(item, i) in topCircles" :key="item.name" class="rank-row">
            <span class="rank">{{ i + 1 }}</span>
            <span class="rank-name">{{ display(item.name) }}</span>
            <span class="rank-count">{{ item.count }} 次</span>
          </div>
          <div v-if="topCircles.length === 0" class="empty">暂无社团数据</div>
        </section>

        <section class="panel">
          <div class="panel-title">标签 Top</div>
          <div v-for="(item, i) in topTags" :key="item.name" class="rank-row">
            <span class="rank">{{ i + 1 }}</span>
            <span class="rank-name">{{ display(item.name) }}</span>
            <span class="rank-count">{{ item.count }} 次</span>
          </div>
          <div v-if="topTags.length === 0" class="empty">暂无标签数据</div>
        </section>

        <section class="panel">
          <div class="panel-title">声优 Top</div>
          <div v-for="(item, i) in topVas" :key="item.name" class="rank-row">
            <span class="rank">{{ i + 1 }}</span>
            <span class="rank-name">{{ display(item.name) }}</span>
            <span class="rank-count">{{ item.count }} 次</span>
          </div>
          <div v-if="topVas.length === 0" class="empty">暂无声优数据</div>
        </section>

        <section class="panel panel-wide">
          <div class="panel-title">按月趋势</div>
          <div class="month-list">
            <div v-for="m in months" :key="m.month" class="month-row">
              <span class="month">{{ m.month }}</span>
              <div class="bar-wrap">
                <div class="bar" :style="{ width: (m.count / maxMonth) * 100 + '%' }"></div>
              </div>
              <span class="month-count">{{ m.count }}</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.stats {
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
}
.btn-ghost {
  margin-left: auto;
  height: 30px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: transparent;
  color: var(--text-2);
  font-size: 11.5px;
  cursor: pointer;
}
.scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 28px 24px;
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
}
.summary {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14px;
  margin-top: 18px;
}
.summary-card {
  padding: 18px;
  border-radius: var(--radius-md);
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.035);
}
.sv {
  font-size: 24px;
  font-weight: 650;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sk {
  margin-top: 6px;
  font-size: 11.5px;
  color: var(--text-3);
}
.grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 14px;
  margin-top: 14px;
}
.panel {
  padding: 16px 18px;
  border-radius: var(--radius-md);
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.03);
}
.panel-wide {
  grid-column: 1 / -1;
}
.panel-title {
  margin-bottom: 12px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text);
}
.rank-row {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 30px;
  font-size: 12px;
  color: var(--text-2);
}
.rank {
  flex: 0 0 18px;
  font-size: 10.5px;
  color: var(--text-3);
}
.rank-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.rank-count {
  flex: 0 0 auto;
  color: var(--accent-strong);
  font-size: 10.5px;
}
.empty,
.state {
  padding: 20px;
  text-align: center;
  color: var(--text-3);
  font-size: 12px;
}
.state-title {
  font-size: 14px;
  color: var(--text);
}
.state-msg {
  margin-top: 6px;
  line-height: 1.7;
}
.month-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.month-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11.5px;
  color: var(--text-2);
}
.month {
  flex: 0 0 64px;
  font-variant-numeric: tabular-nums;
}
.bar-wrap {
  flex: 1;
  height: 7px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.07);
  overflow: hidden;
}
.bar {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #6f95e8, var(--accent));
}
.month-count {
  flex: 0 0 30px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 1050px) {
  .grid {
    grid-template-columns: 1fr;
  }
}
</style>
