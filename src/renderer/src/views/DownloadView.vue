<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import type { Aria2Task, TrackGroup, TrackItem, WorkItem } from '../../../shared/types'
import { ICONS } from '../icons'
import { usePlayer } from '../composables/usePlayer'
import { useSession } from '../composables/useSession'

const player = usePlayer()
const ps = player.state
const { state: session } = useSession()

const cfg = reactive({ aria2Url: '', downloadDir: '' })
const aria2Secret = ref('')
const busy = ref(false)
const testing = ref(false)
const configBusy = ref(false)
const msg = ref<{ type: 'ok' | 'err'; text: string } | null>(null)
const configNotice = ref<{ type: 'ok' | 'err'; text: string } | null>(null)

const tasks = ref<{ active: Aria2Task[]; waiting: Aria2Task[]; stopped: Aria2Task[] }>({
  active: [],
  waiting: [],
  stopped: []
})
const tasksLoading = ref(false)
const tasksError = ref('')
const globalSpeed = ref(0)
let taskTimer: ReturnType<typeof setInterval> | undefined

const hasWork = computed(() => !!ps.work && ps.queue.length > 0)
const urls = computed(() => ps.queue.map((t) => t.downloadUrl).filter(Boolean))
const allTasks = computed(() => [
  ...tasks.value.active,
  ...tasks.value.waiting,
  ...tasks.value.stopped
])

async function loadCfg(): Promise<void> {
  try {
    const c = await window.api.settings.get()
    cfg.aria2Url = c.aria2Url
    aria2Secret.value = c.aria2Secret
    cfg.downloadDir = c.downloadDir
  } catch {
    // 忽略
  }
}

async function testConnection(): Promise<void> {
  testing.value = true
  msg.value = null
  try {
    const r = await window.api.aria2.test()
    msg.value = { type: r.ok ? 'ok' : 'err', text: r.message }
  } catch (e) {
    msg.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  } finally {
    testing.value = false
  }
}

async function pickFolder(): Promise<void> {
  try {
    const res = await window.api.dialog.chooseFolder(cfg.downloadDir)
    if (res.canceled || !res.path) return
    cfg.downloadDir = res.path
  } catch {
    // 忽略
  }
}

async function saveConfig(): Promise<void> {
  if (configBusy.value) return
  configBusy.value = true
  configNotice.value = null
  try {
    const c = await window.api.settings.save({
      aria2Url: cfg.aria2Url,
      aria2Secret: aria2Secret.value,
      downloadDir: cfg.downloadDir
    })
    cfg.aria2Url = c.aria2Url
    aria2Secret.value = c.aria2Secret
    cfg.downloadDir = c.downloadDir
    const r = await window.api.aria2.test()
    configNotice.value = r.ok
      ? { type: 'ok', text: '下载设置已保存，aria2 连接正常' }
      : { type: 'err', text: `设置已保存，但连接失败：${r.message}` }
  } catch (e) {
    configNotice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  } finally {
    configBusy.value = false
  }
}

async function downloadAll(): Promise<void> {
  if (!hasWork.value || busy.value) return
  busy.value = true
  msg.value = null
  try {
    const r = await window.api.aria2.add(urls.value, cfg.downloadDir)
    msg.value = { type: r.ok ? 'ok' : 'err', text: r.message }
  } catch (e) {
    msg.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  } finally {
    busy.value = false
  }
}

function formatSize(bytes: number): string {
  const n = Number(bytes) || 0
  if (n <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`
}

function formatSpeed(bytes: number): string {
  return `${formatSize(bytes)}/s`
}

const VIDEO_EXTS = /\.(mp4|mkv|avi|webm|mov|m4v|wmv|flv|ts)$/i

/** 下载完成后直接用本地文件播放（复用播放器的本地文件能力） */
async function playTask(task: Aria2Task): Promise<void> {
  const file = (task.files ?? []).find((f) => VIDEO_EXTS.test(f)) || (task.files ?? [])[0]
  if (!file) return
  try {
    const url = await window.api.media.fileUrl(file)
    if (!url) {
      msg.value = { type: 'err', text: '本地文件不存在或已被移动' }
      return
    }
    const name = task.name.replace(/\.[^.]+$/, '') || file
    const track: TrackItem = {
      key: file,
      title: name,
      duration: 0,
      streamUrl: url,
      lowUrl: '',
      downloadUrl: '',
      subtitleUrl: '',
      isVideo: VIDEO_EXTS.test(file),
      needsDownload: false
    }
    const work: WorkItem = {
      id: `local:${task.gid}`,
      rj: '',
      title: name,
      circle: '',
      cover: '',
      mainCover: '',
      tags: [],
      vas: [],
      hasSubtitle: false,
      nsfw: false,
      dlCount: '',
      rate: 0,
      release: '',
      price: 0,
      languageEditions: [],
      userRating: null
    }
    const group: TrackGroup = { key: `local:${task.gid}`, label: '下载文件', tracks: [track] }
    player.playWork(work, group, 0)
    msg.value = { type: 'ok', text: '已开始播放下载的文件' }
  } catch {
    msg.value = { type: 'err', text: '播放失败，请到「本地曲库」打开' }
  }
}

function taskProgress(task: Aria2Task): number {
  if (!task.totalLength) return 0
  return Math.min(100, Math.round((task.completedLength / task.totalLength) * 100))
}

function taskStatus(task: Aria2Task): string {
  // aria2 对成功任务也返回字符串 "0"，必须排除
  if (task.errorCode && task.errorCode !== '0') {
    return task.errorMessage || `失败（${task.errorCode}）`
  }
  if (task.status === 'active') return '下载中'
  if (task.status === 'waiting') return '等待中'
  if (task.status === 'paused') return '已暂停'
  if (task.status === 'stopped') return '已完成'
  return task.status || '未知'
}

async function loadTasks(): Promise<void> {
  tasksLoading.value = true
  try {
    const res = await window.api.aria2.tasks()
    if (res.ok && res.data) {
      tasks.value = {
        active: res.data.active,
        waiting: res.data.waiting,
        stopped: res.data.stopped
      }
      globalSpeed.value = res.data.downloadSpeed
      tasksError.value = ''
    } else {
      tasksError.value = res.message || '读取下载任务失败'
    }
  } catch (e) {
    tasksError.value = e instanceof Error ? e.message : String(e)
  } finally {
    tasksLoading.value = false
  }
}

async function controlTask(task: Aria2Task, action: 'pause' | 'resume' | 'remove' | 'clear'): Promise<void> {
  try {
    const res = await window.api.aria2.control(task.gid, action)
    msg.value = { type: res.ok ? 'ok' : 'err', text: res.message }
    await loadTasks()
  } catch (e) {
    msg.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  }
}

onMounted(() => {
  void loadCfg()
  void loadTasks()
  taskTimer = setInterval(() => void loadTasks(), 2000)
})
onBeforeUnmount(() => {
  if (taskTimer) clearInterval(taskTimer)
})
</script>

<template>
  <div class="downloads">
    <div class="topbar">
      <div class="title-chip">
        <span class="ico" v-html="ICONS.downloads"></span>
        <span>下载</span>
      </div>
    </div>

    <div class="scroll">
      <div class="page-head">
        <div>
          <h1>下载</h1>
          <p>通过 aria2 / Motrix 的 RPC 把音轨下载到本地；需要先运行 aria2 或 Motrix 并开启 RPC。</p>
        </div>
      </div>

      <section class="card cfg-card">
        <div class="card-title">下载设置</div>
        <div class="config-grid">
          <label class="field">
            <span class="lbl">aria2 RPC 地址</span>
            <input
              v-model="cfg.aria2Url"
              class="input"
              type="text"
              placeholder="http://127.0.0.1:16800/jsonrpc"
              spellcheck="false"
            />
          </label>
          <label class="field">
            <span class="lbl">RPC 密钥（Secret，可空）</span>
            <input
              v-model="aria2Secret"
              class="input"
              type="password"
              placeholder="未设置可留空"
              autocomplete="off"
            />
          </label>
          <label class="field field-wide">
            <span class="lbl">下载保存目录</span>
            <div class="field-row">
              <input
                v-model="cfg.downloadDir"
                class="input"
                type="text"
                placeholder="选择保存目录（可空，用 aria2 默认目录）"
                spellcheck="false"
              />
              <button type="button" class="btn-ghost" @click="pickFolder">选择…</button>
            </div>
          </label>
        </div>
        <div class="config-actions">
          <button type="button" class="btn-primary" :disabled="configBusy" @click="saveConfig">
            {{ configBusy ? '保存并测试中…' : '保存并测试连接' }}
          </button>
          <button type="button" class="btn-ghost" :disabled="testing" @click="testConnection">
            {{ testing ? '测试中…' : '仅测试连接' }}
          </button>
          <span class="hint">推荐使用 Motrix，开启 RPC（默认 16800 端口）后即可在本页提交任务</span>
        </div>
        <div v-if="configNotice" class="notice" :class="configNotice.type">{{ configNotice.text }}</div>
      </section>

      <div v-if="msg" class="notice" :class="msg.type">{{ msg.text }}</div>

      <section class="card task-card aria-card">
        <div class="task-head">
          <div class="card-title">下载任务</div>
          <div class="task-head-right">
            <span v-if="globalSpeed > 0" class="speed">{{ formatSpeed(globalSpeed) }}</span>
            <button type="button" class="btn-ghost" :disabled="tasksLoading" @click="loadTasks">
              {{ tasksLoading ? '刷新中…' : '刷新' }}
            </button>
          </div>
        </div>
        <div v-if="tasksError" class="notice err">{{ tasksError }}</div>
        <div v-else-if="allTasks.length === 0" class="empty">当前没有下载任务</div>
        <div v-else class="aria-list">
          <div v-for="task in allTasks" :key="task.gid" class="aria-row">
            <div class="aria-top">
              <span class="aria-name" :class="{ masked: session.nonPrivate }">
                {{ session.nonPrivate ? '文件名已隐藏' : task.name }}
              </span>
              <span class="aria-status">{{ taskStatus(task) }}</span>
            </div>
            <div class="aria-progress">
              <div class="bar" :style="{ width: taskProgress(task) + '%' }"></div>
            </div>
            <div class="aria-meta">
              <span>{{ taskProgress(task) }}%</span>
              <span>{{ formatSize(task.completedLength) }} / {{ formatSize(task.totalLength) }}</span>
              <span v-if="task.downloadSpeed > 0">{{ formatSpeed(task.downloadSpeed) }}</span>
              <span class="gid">{{ task.gid.slice(0, 8) }}</span>
            </div>
            <div class="aria-actions">
              <button
                v-if="task.status === 'active'"
                type="button"
                @click="controlTask(task, 'pause')"
              >
                暂停
              </button>
              <button
                v-if="task.status === 'paused' || task.status === 'waiting'"
                type="button"
                @click="controlTask(task, 'resume')"
              >
                继续
              </button>
              <button
                v-if="task.status === 'active' || task.status === 'waiting' || task.status === 'paused'"
                type="button"
                @click="controlTask(task, 'remove')"
              >
                移除
              </button>
              <button
                v-if="task.status === 'stopped' && task.files?.length"
                type="button"
                @click="playTask(task)"
              >
                播放
              </button>
              <button
                v-if="task.status === 'stopped'"
                type="button"
                @click="controlTask(task, 'clear')"
              >
                清除记录
              </button>
            </div>
          </div>
        </div>
      </section>

      <section class="card task-card">
        <div class="card-title">下载当前作品</div>
        <template v-if="hasWork">
          <div class="dl-work" :class="{ masked: session.nonPrivate }">
            {{ session.nonPrivate ? '名称已隐藏' : ps.current?.title || '' }}
          </div>
          <div class="dl-sub">
            {{ session.nonPrivate ? '非私人模式' : ps.work?.title || '' }}
            · 共 {{ ps.queue.length }} 个音轨
          </div>
          <div class="dl-list">
            <div v-for="(t, i) in ps.queue" :key="t.key" class="dl-row">
              <span class="idx">{{ String(i + 1).padStart(2, '0') }}</span>
              <span class="name" :class="{ masked: session.nonPrivate }">
                {{ session.nonPrivate ? '名称已隐藏' : t.title }}
              </span>
              <span class="st" :class="{ ok: !!t.downloadUrl }">
                {{ t.downloadUrl ? '可下载' : '无地址' }}
              </span>
            </div>
          </div>
          <div class="dl-actions">
            <button
              type="button"
              class="btn-primary"
              :disabled="busy || urls.length === 0"
              @click="downloadAll"
            >
              {{ busy ? '提交中…' : `下载全部音轨（${urls.length}）` }}
            </button>
            <span class="hint">下载任务会出现在 aria2 / Motrix 的下载列表中</span>
          </div>
        </template>
        <div v-else class="empty">
          还没有正在播放的作品，先在「全部」页播放一个作品，再回来下载。
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.downloads {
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
.btn-ghost {
  height: 30px;
  padding: 0 13px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: transparent;
  color: var(--text-2);
  font-size: 11.5px;
  cursor: pointer;
}
.btn-ghost:hover:not(:disabled) {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.2);
}
.btn-ghost:disabled {
  opacity: 0.5;
}

.scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 28px 18px;
}
.page-head {
  margin-top: 6px;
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

.card {
  margin-top: 18px;
  padding: 18px 20px;
  border-radius: var(--radius-lg);
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.035);
  backdrop-filter: blur(22px);
  box-shadow: 0 18px 44px rgba(0, 0, 0, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.04);
}
.config-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
.field {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.field-wide {
  grid-column: 1 / -1;
}
.lbl {
  margin-bottom: 7px;
  font-size: 12px;
  color: var(--text-2);
}
.field-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.input {
  height: 38px;
  width: 100%;
  padding: 0 12px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text);
  font-size: 12.5px;
  outline: none;
}
.input::placeholder {
  color: var(--text-3);
}
.input:focus {
  border-color: rgba(138, 180, 255, 0.5);
}
.field-row .input {
  flex: 1;
  min-width: 0;
}
.field-row .btn-ghost {
  flex: 0 0 auto;
  height: 38px;
  padding: 0 14px;
  border-radius: var(--radius-sm);
}
.config-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  flex-wrap: wrap;
}
.hint {
  font-size: 11px;
  color: var(--text-3);
}

.notice {
  margin-top: 14px;
  padding: 9px 12px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  line-height: 1.5;
}
.notice.ok {
  border: 1px solid rgba(110, 231, 183, 0.22);
  background: rgba(110, 231, 183, 0.07);
  color: var(--ok);
}
.notice.err {
  border: 1px solid rgba(255, 120, 130, 0.22);
  background: rgba(255, 120, 130, 0.07);
  color: #ff9ea2;
}

.card-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--text);
  margin-bottom: 10px;
}
.dl-work {
  font-size: 14px;
  font-weight: 500;
  color: var(--text);
  overflow-wrap: anywhere;
}
.dl-work.masked {
  color: var(--text-2);
  letter-spacing: 0.8px;
}
.dl-sub {
  margin-top: 5px;
  font-size: 11.5px;
  color: var(--text-3);
  overflow-wrap: anywhere;
}
.dl-list {
  margin-top: 14px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 260px;
  overflow-y: auto;
}
.dl-row {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 34px;
  padding: 0 8px;
  border-radius: 8px;
  font-size: 12px;
  color: var(--text-2);
}
.dl-row:hover {
  background: rgba(255, 255, 255, 0.04);
}
.dl-row .idx {
  flex: 0 0 22px;
  color: var(--text-3);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}
.dl-row .name {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dl-row .name.masked {
  color: var(--text-3);
  letter-spacing: 0.4px;
}
.dl-row .st {
  flex: 0 0 auto;
  font-size: 10.5px;
  color: var(--text-3);
}
.dl-row .st.ok {
  color: var(--ok);
}
.dl-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  flex-wrap: wrap;
}
.btn-primary {
  height: 36px;
  padding: 0 16px;
  border: 0;
  border-radius: 10px;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
.btn-primary:hover:not(:disabled) {
  background: var(--accent-strong);
}
.btn-primary:disabled {
  opacity: 0.5;
  cursor: default;
}
.empty {
  padding: 22px 8px;
  text-align: center;
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.7;
}
.task-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.task-head .card-title {
  margin-bottom: 0;
}
.task-head-right {
  display: flex;
  align-items: center;
  gap: 10px;
}
.speed {
  font-size: 11px;
  color: var(--accent-strong);
  font-variant-numeric: tabular-nums;
}
.task-head-right .btn-ghost {
  margin-left: 0;
  height: 28px;
}
.aria-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 14px;
}
.aria-row {
  padding: 11px 12px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.07);
  background: rgba(255, 255, 255, 0.025);
}
.aria-top {
  display: flex;
  align-items: center;
  gap: 10px;
}
.aria-name {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.aria-name.masked {
  color: var(--text-3);
  letter-spacing: 0.4px;
}
.aria-status {
  flex: 0 0 auto;
  font-size: 10.5px;
  color: var(--accent-strong);
}
.aria-progress {
  height: 5px;
  margin-top: 9px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
}
.aria-progress .bar {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #6f95e8, var(--accent));
}
.aria-meta {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 7px;
  font-size: 10.5px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.aria-meta .gid {
  margin-left: auto;
  opacity: 0.6;
}
.aria-actions {
  display: flex;
  justify-content: flex-end;
  gap: 7px;
  margin-top: 8px;
}
.aria-actions button {
  height: 24px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: transparent;
  color: var(--text-2);
  font-size: 10.5px;
  cursor: pointer;
}
.aria-actions button:hover {
  color: var(--accent-strong);
  border-color: rgba(138, 180, 255, 0.4);
}
</style>
