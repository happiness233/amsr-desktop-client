<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { WorkItem } from '../../../shared/types'
import { ICONS } from '../icons'
import { clearPlayStats, getPlayStats, type PlayStatEntry } from '../composables/usePlayer'
import { useSession } from '../composables/useSession'
import { getWorkNotes } from '../composables/useWorkNotes'
import { langBucket, workEditionLabel } from '../utils/edition'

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

/** 我的评分分布（本机记录） */
const ratingDist = computed(() => {
  const notes = getWorkNotes()
  const counts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  let total = 0
  for (const n of Object.values(notes)) {
    if (n.rating && n.rating >= 1 && n.rating <= 5) {
      counts[n.rating] += 1
      total += 1
    }
  }
  return { counts, total }
})
const maxRating = computed(() => Math.max(1, ...Object.values(ratingDist.value.counts)))

/** 字幕覆盖率（按播放过的不同作品） */
const subtitleStats = computed(() => {
  const list = entries.value.map((e) => e.work)
  const withSub = list.filter((w) => w.hasSubtitle).length
  const total = list.length
  return { total, withSub, without: total - withSub, ratio: total ? Math.round((withSub / total) * 100) : 0 }
})

/** 语言版本分布（按播放过的不同作品自身版本） */
const langStats = computed(() => {
  const map: Record<string, number> = { 'zh-cn': 0, 'zh-tw': 0, ja: 0, ko: 0, other: 0 }
  for (const e of entries.value) {
    const bucket = langBucket(workEditionLabel(e.work))
    map[bucket] = (map[bucket] ?? 0) + 1
  }
  const labels: Record<string, string> = {
    'zh-cn': '简体中文',
    'zh-tw': '繁体中文',
    ja: '日文',
    ko: '韩文',
    other: '其他 / 未知'
  }
  const max = Math.max(1, ...Object.values(map))
  return Object.entries(map)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => ({ key, label: labels[key] ?? key, count, pct: (count / max) * 100 }))
})

/** 价格区间分布 */
const priceStats = computed(() => {
  const buckets = [
    { label: '免费', min: 0, max: 0 },
    { label: '1–500', min: 1, max: 500 },
    { label: '501–1000', min: 501, max: 1000 },
    { label: '1001–2000', min: 1001, max: 2000 },
    { label: '2001+', min: 2001, max: 1e9 }
  ]
  const counts = buckets.map((b) => ({
    label: b.label,
    count: entries.value.filter((e) => {
      const p = Number(e.work.price ?? 0)
      return p >= b.min && p <= b.max
    }).length
  }))
  const max = Math.max(1, ...counts.map((c) => c.count))
  return counts.map((c) => ({ ...c, pct: (c.count / max) * 100 }))
})

/** 发售年份分布（近 8 年） */
const yearStats = computed(() => {
  const map = new Map<string, number>()
  for (const e of entries.value) {
    const y = String(e.work.release ?? '').slice(0, 4)
    if (!/^\d{4}$/.test(y)) continue
    map.set(y, (map.get(y) ?? 0) + 1)
  }
  const list = Array.from(map, ([year, count]) => ({ year, count })).sort((a, b) =>
    a.year.localeCompare(b.year)
  ).slice(-8)
  const max = Math.max(1, ...list.map((x) => x.count))
  return list.map((x) => ({ ...x, pct: (x.count / max) * 100 }))
})

/** 收藏与已听对比 */
const favCount = ref(0)
const favHeard = computed(() => entries.value.filter((e) => favIds.value.includes(String(e.work.id))).length)
const favIds = ref<string[]>([])
async function loadFavIds(): Promise<void> {
  try {
    const res = await window.api.favorites.ids()
    if (res.ok && res.data) {
      favIds.value = res.data
      favCount.value = res.data.length
    }
  } catch {
    // 忽略
  }
}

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
  void loadFavIds()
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

        <section class="panel">
          <div class="panel-title">我的评分分布</div>
          <div v-for="n in [5, 4, 3, 2, 1]" :key="n" class="month-row">
            <span class="month">★{{ n }}</span>
            <div class="bar-wrap"><div class="bar" :style="{ width: ((ratingDist.counts[n] ?? 0) / maxRating) * 100 + '%' }"></div></div>
            <span class="month-count">{{ ratingDist.counts[n] ?? 0 }}</span>
          </div>
          <div v-if="ratingDist.total === 0" class="empty">还没有评分记录，可在收藏页给作品评分</div>
        </section>

        <section class="panel">
          <div class="panel-title">字幕与收藏对比</div>
          <div class="kv-row"><span>播放过的作品</span><b>{{ subtitleStats.total }}</b></div>
          <div class="kv-row"><span>其中带字幕</span><b>{{ subtitleStats.withSub }}（{{ subtitleStats.ratio }}%）</b></div>
          <div class="kv-row"><span>其中无字幕</span><b>{{ subtitleStats.without }}</b></div>
          <div class="kv-row"><span>我的收藏总数</span><b>{{ favCount }}</b></div>
          <div class="kv-row"><span>收藏中已听过</span><b>{{ favHeard }}</b></div>
        </section>

        <section class="panel">
          <div class="panel-title">语言版本分布</div>
          <div v-for="l in langStats" :key="l.key" class="month-row">
            <span class="month">{{ l.label }}</span>
            <div class="bar-wrap"><div class="bar" :style="{ width: l.pct + '%' }"></div></div>
            <span class="month-count">{{ l.count }}</span>
          </div>
          <div v-if="langStats.length === 0" class="empty">暂无语言版本数据</div>
        </section>

        <section class="panel">
          <div class="panel-title">价格区间分布</div>
          <div v-for="p in priceStats" :key="p.label" class="month-row">
            <span class="month">{{ p.label }}</span>
            <div class="bar-wrap"><div class="bar" :style="{ width: p.pct + '%' }"></div></div>
            <span class="month-count">{{ p.count }}</span>
          </div>
        </section>

        <section class="panel">
          <div class="panel-title">发售年份分布</div>
          <div v-for="y in yearStats" :key="y.year" class="month-row">
            <span class="month">{{ y.year }}</span>
            <div class="bar-wrap"><div class="bar" :style="{ width: y.pct + '%' }"></div></div>
            <span class="month-count">{{ y.count }}</span>
          </div>
          <div v-if="yearStats.length === 0" class="empty">暂无发售日期数据</div>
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

.kv-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
  font-size: 12px;
  color: var(--text-2);
}
.kv-row:last-child {
  border-bottom: 0;
}
.kv-row b {
  color: var(--text);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
</style>
