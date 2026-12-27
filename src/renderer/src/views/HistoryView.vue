<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { HistoryItem, WorkItem } from '../../../shared/types'
import { ICONS } from '../icons'
import WorkCard from '../components/WorkCard.vue'
import NetworkErrorHint from '../components/NetworkErrorHint.vue'
import { useSession } from '../composables/useSession'
import { usePlayer } from '../composables/usePlayer'

const emit = defineEmits<{ (e: 'open', work: WorkItem): void }>()
const { state: session } = useSession()
const player = usePlayer()

const items = ref<HistoryItem[]>([])
const loading = ref(true)
const error = ref('')
/** 正在从历史加载音轨并续播的条目 */
const resumeBusy = ref('')
const resumeMsg = ref('')

function itemKey(item: HistoryItem): string {
  return `${item.work.id}::${item.trackKey || item.trackTitle || ''}::${item.playedAt}`
}

/** 点击历史条目的「续播」：定位到当时的音轨分组与音轨并播放 */
async function resumeItem(item: HistoryItem): Promise<void> {
  const work = item.work
  if (!work?.id || resumeBusy.value) return
  resumeBusy.value = itemKey(item)
  resumeMsg.value = ''
  try {
    const res = await window.api.tracks.list(work.id)
    if (!res.ok || !res.data) {
      resumeMsg.value = res.message || '无法加载该作品的音轨'
      return
    }
    const groups = res.data.groups
    let group = item.groupKey ? groups.find((g) => g.key === item.groupKey) : undefined
    let idx = group && item.trackKey ? group.tracks.findIndex((t) => t.key === item.trackKey) : -1
    if ((!group || idx < 0) && item.trackKey) {
      for (const g of groups) {
        const i = g.tracks.findIndex((t) => t.key === item.trackKey)
        if (i >= 0) {
          group = g
          idx = i
          break
        }
      }
    }
    if ((!group || idx < 0) && item.trackTitle) {
      for (const g of groups) {
        const i = g.tracks.findIndex((t) => t.title === item.trackTitle)
        if (i >= 0) {
          group = g
          idx = i
          break
        }
      }
    }
    if (!group) {
      group = groups[0]
      idx = 0
    }
    if (!group || group.tracks.length === 0) {
      resumeMsg.value = '该作品没有可播放的音轨'
      return
    }
    if (idx < 0) idx = 0
    player.playWork(work, group, idx)
  } catch (e) {
    resumeMsg.value = e instanceof Error ? e.message : String(e)
  } finally {
    resumeBusy.value = ''
  }
}

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  try {
    const res = await window.api.history.list()
    if (res.ok && res.data) {
      items.value = res.data
    } else {
      items.value = []
      error.value = res.message || '加载历史失败'
    }
  } catch (e) {
    items.value = []
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

async function clearAll(): Promise<void> {
  if (!window.confirm('确定清空全部播放历史吗？')) return
  await window.api.history.clear()
  await load()
  // 同步已打开的发现页「最近播放」，避免残留旧数据
  window.dispatchEvent(new Event('happiear:history-changed'))
}

function fmtTime(ts: number): string {
  const d = new Date(ts)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

onMounted(() => {
  void load()
  window.addEventListener('happiear:history-changed', onHistoryChanged)
})
onBeforeUnmount(() => {
  window.removeEventListener('happiear:history-changed', onHistoryChanged)
})

function onHistoryChanged(): void {
  void load()
}
</script>

<template>
  <div class="history">
    <div class="topbar">
      <div class="title-chip">
        <span class="ico" v-html="ICONS.history"></span>
        <span>播放历史</span>
        <span v-if="items.length" class="num">{{ items.length }}</span>
      </div>
      <button type="button" class="btn-clear" :disabled="items.length === 0" @click="clearAll">
        清空历史
      </button>
    </div>

    <div class="scroll">
      <div class="page-head">
        <div>
          <h1>播放历史</h1>
          <p>按音轨记录最近听过的内容（最多保存 120 条，仅记录在本机，不随账号同步），点「续播」可从该音轨继续。</p>
        </div>
      </div>
      <div v-if="resumeMsg" class="resume-msg">{{ resumeMsg }}</div>

      <div v-if="loading" class="grid" aria-hidden="true">
        <div v-for="i in 10" :key="i" class="sk-card">
          <div class="sk-cover"></div>
          <div class="sk-line w1"></div>
          <div class="sk-line w2"></div>
        </div>
      </div>

      <div v-else-if="error" class="state">
        <span class="state-ico" v-html="ICONS.alert"></span>
        <div class="state-title">加载失败</div>
        <div class="state-msg">{{ error }}</div>
        <NetworkErrorHint />
        <button type="button" class="btn-primary" @click="load">重试</button>
      </div>

      <div v-else-if="items.length === 0" class="state">
        <span class="state-ico" v-html="ICONS.history"></span>
        <div class="state-title">还没有播放记录</div>
        <div class="state-msg">播放任意作品后，这里会自动记录最近听过的内容。</div>
      </div>

      <div v-else class="grid">
        <div v-for="item in items" :key="item.work.id + '-' + item.playedAt" class="hist-cell">
          <WorkCard :work="item.work" @open="emit('open', $event)" />
          <div class="hist-time">
            <span class="hist-meta">
              {{ fmtTime(item.playedAt) }}
              <template v-if="item.trackTitle">
                · {{ session.nonPrivate ? '音轨已隐藏' : item.trackTitle }}
              </template>
              <template v-if="item.groupLabel && !session.nonPrivate">
                （{{ item.groupLabel }}）
              </template>
            </span>
            <button
              type="button"
              class="hist-resume"
              :disabled="!!resumeBusy"
              :title="session.nonPrivate ? '续播该音轨' : `续播：${item.trackTitle || '该音轨'}`"
              @click.stop="resumeItem(item)"
            >
              {{ resumeBusy === itemKey(item) ? '加载中…' : '▶ 续播' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.history {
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
}
.btn-clear {
  margin-left: auto;
  height: 30px;
  padding: 0 13px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: transparent;
  color: var(--text-2);
  font-size: 11.5px;
  cursor: pointer;
}
.btn-clear:hover:not(:disabled) {
  color: #ff9ea2;
  border-color: rgba(229, 72, 77, 0.45);
}
.btn-clear:disabled {
  opacity: 0.4;
  cursor: default;
}

.scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 14px 28px 18px;
}
.page-head {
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

.grid {
  margin-top: 18px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
  gap: 18px;
}
.hist-cell {
  min-width: 0;
}
.hist-time {
  margin-top: 6px;
  padding: 0 2px;
  font-size: 10.5px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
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

.hist-time {
  display: flex;
  align-items: center;
  gap: 6px;
}
.hist-meta {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hist-resume {
  flex: 0 0 auto;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  border: 1px solid rgba(138, 180, 255, 0.32);
  background: rgba(138, 180, 255, 0.1);
  color: var(--accent-strong);
  font-size: 9.5px;
  line-height: 18px;
  cursor: pointer;
  white-space: nowrap;
}
.hist-resume:hover:not(:disabled) {
  background: rgba(138, 180, 255, 0.2);
}
.hist-resume:disabled {
  opacity: 0.5;
  cursor: default;
}
.resume-msg {
  margin-top: 10px;
  padding: 8px 12px;
  border-radius: 9px;
  border: 1px solid rgba(255, 120, 130, 0.3);
  background: rgba(255, 120, 130, 0.08);
  color: #ff9ea2;
  font-size: 11.5px;
}
</style>
