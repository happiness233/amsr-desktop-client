<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive } from 'vue'
import type { UpdaterStatus } from '../../../shared/types'
import { ICONS } from '../icons'
import { useSession } from '../composables/useSession'

defineProps<{ active: string }>()
const emit = defineEmits<{
  (e: 'navigate', key: string): void
  (e: 'open-update'): void
}>()

const { state } = useSession()

const updaterStatus = reactive<UpdaterStatus>({
  checking: false,
  available: false,
  version: null,
  downloading: false,
  progress: 0,
  transferred: 0,
  total: 0,
  speed: 0,
  stalled: false,
  downloaded: false,
  upToDate: false,
  error: '',
  currentVersion: '',
  releaseNotes: ''
})
let offUpdaterStatus: (() => void) | undefined
const updaterBusy = computed(() => updaterStatus.checking || updaterStatus.downloading)
const updaterText = computed(() => {
  if (updaterStatus.error) return '检查失败'
  if (updaterStatus.checking) return '检查中…'
  if (updaterStatus.downloading)
    return updaterStatus.stalled
      ? `下载停滞 ${updaterStatus.progress}%`
      : `下载中 ${updaterStatus.progress}%`
  if (updaterStatus.downloaded) return `重启并安装 ${updaterStatus.version || ''}`
  if (updaterStatus.available) return `发现新版本 ${updaterStatus.version || ''}`
  if (updaterStatus.upToDate) return '已是最新版'
  return '检查更新'
})

async function checkUpdate(): Promise<void> {
  try {
    // 已下载完成时，侧边栏按钮的含义是「重启并安装」，不能再重新检查把下载状态清掉
    const current = await window.api.updater.status()
    Object.assign(updaterStatus, current)
    if (current.downloaded && current.version) {
      const res = await window.api.updater.install()
      if (res && !res.ok) {
        updaterStatus.error = res.message || '启动安装失败'
        emit('open-update')
      }
      return
    }
    const next = await window.api.updater.check()
    Object.assign(updaterStatus, next)
    if ((next.available || next.downloaded) && next.version) emit('open-update')
  } catch (e) {
    updaterStatus.error = e instanceof Error ? e.message : String(e)
  }
}

onMounted(async () => {
  // 先注册监听，避免初始状态读取失败时后续状态更新全部收不到
  offUpdaterStatus = window.api.updater.onStatus((s) => {
    Object.assign(updaterStatus, s)
  })
  try {
    Object.assign(updaterStatus, await window.api.updater.status())
  } catch {
    // 忽略更新状态读取失败
  }
})

onBeforeUnmount(() => {
  offUpdaterStatus?.()
})

interface NavItem {
  key: string
  label: string
}

const groups: { label: string; items: NavItem[] }[] = [
  {
    label: '浏览',
    items: [
      { key: 'discover', label: '全部' },
      { key: 'search', label: '搜索' },
      { key: 'tags', label: '分类标签' }
    ]
  },
  {
    label: '我的',
    items: [
      { key: 'star', label: '我的收藏' },
      { key: 'playlists', label: '播放列表' },
      { key: 'history', label: '播放历史' },
      { key: 'stats', label: '听歌统计' }
    ]
  },
  {
    label: '本地',
    items: [
      { key: 'subtitles', label: '本地字幕' },
      { key: 'local-library', label: '本地曲库' },
      { key: 'downloads', label: '下载' }
    ]
  }
]

const displayName = computed(() => {
  if (state.nonPrivate) return state.loggedIn ? '已登录账号' : '未登录'
  if (!state.loggedIn) return '未登录'
  const u = state.user
  const email = typeof u?.email === 'string' ? u.email : ''
  if (email) return email.split('@')[0]
  const name = typeof u?.name === 'string' ? u.name : ''
  return name || '已登录'
})

const initial = computed(() => {
  if (state.nonPrivate) return '•'
  return displayName.value.charAt(0).toUpperCase() || 'A'
})
</script>

<template>
  <aside class="sidebar">
    <div class="logo">
      <div class="name">Happi<span>Ear</span></div>
      <div class="sub">悦耳 · DESKTOP CLIENT</div>
    </div>

    <div v-for="group in groups" :key="group.label" class="nav-group">
      <div class="nav-label">{{ group.label }}</div>
      <button
        v-for="item in group.items"
        :key="item.key"
        type="button"
        class="nav-item"
        :class="{ active: active === item.key }"
        @click="emit('navigate', item.key)"
      >
        <span class="nav-ico" v-html="ICONS[item.key]"></span>
        <span>{{ item.label }}</span>
      </button>
    </div>

    <div class="side-spacer"></div>

    <div class="update-card">
      <button
        type="button"
        class="upd-check"
        :disabled="updaterBusy"
        :title="updaterStatus.error || updaterText"
        @click="checkUpdate"
      >
        <span class="upd-label">{{ updaterText }}</span>
        <span v-if="updaterStatus.available || updaterStatus.downloaded" class="upd-new">NEW</span>
        <span
          v-if="updaterStatus.currentVersion && !updaterStatus.available && !updaterStatus.downloaded"
          class="upd-ver"
        >
          v{{ updaterStatus.currentVersion }}
        </span>
      </button>
    </div>

    <button
      type="button"
      class="nav-item settings-item"
      :class="{ active: active === 'settings' }"
      @click="emit('navigate', 'settings')"
    >
      <span class="nav-ico" v-html="ICONS.settings"></span>
      <span>设置</span>
    </button>

    <button type="button" class="account" title="账号与服务器设置" @click="emit('navigate', 'settings')">
      <span class="avatar">{{ initial }}</span>
      <span class="who">
        <span class="nm">{{ displayName }}</span>
        <span class="st" :class="{ off: !state.loggedIn }">{{ state.loggedIn ? '已登录' : '未登录' }}</span>
      </span>
    </button>
  </aside>
</template>

<style scoped>
.sidebar {
  width: 212px;
  flex: 0 0 212px;
  padding: 18px 12px 14px;
  display: flex;
  flex-direction: column;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.045), rgba(255, 255, 255, 0.015));
  border-right: 1px solid rgba(255, 255, 255, 0.06);
  backdrop-filter: blur(24px);
}
.logo {
  padding: 4px 10px 18px;
}
.logo .name {
  font-size: 19px;
  font-weight: 650;
  letter-spacing: 0.5px;
  color: #fff;
}
.logo .name span {
  color: var(--accent);
}
.logo .sub {
  margin-top: 3px;
  font-size: 10.5px;
  color: var(--text-3);
  letter-spacing: 0.6px;
}
.nav-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.nav-label {
  padding: 14px 10px 6px;
  font-size: 10.5px;
  color: var(--text-3);
  letter-spacing: 0.8px;
}
.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  height: 38px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-2);
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.nav-item:hover {
  background: rgba(255, 255, 255, 0.05);
  color: var(--text);
}
.nav-item.active {
  background: rgba(138, 180, 255, 0.13);
  color: var(--accent-strong);
}
.nav-item.active::before {
  content: "";
  position: absolute;
  left: 0;
  top: 11px;
  bottom: 11px;
  width: 3px;
  border-radius: 3px;
  background: var(--accent);
}
.nav-ico {
  display: inline-flex;
  opacity: 0.9;
}
.side-spacer {
  flex: 1;
}
.update-card {
  margin-bottom: 4px;
}
.upd-ver {
  margin-left: auto;
  font-size: 9.5px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.upd-check {
  width: 100%;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(138, 180, 255, 0.32);
  background: rgba(138, 180, 255, 0.12);
  color: var(--accent-strong);
  font-size: 11.5px;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.upd-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.upd-new {
  display: inline-flex;
  align-items: center;
  height: 15px;
  padding: 0 5px;
  border-radius: 4px;
  background: #e5484d;
  color: #fff;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.4px;
  line-height: 15px;
}
.upd-check:hover:not(:disabled) {
  background: rgba(138, 180, 255, 0.2);
  border-color: rgba(138, 180, 255, 0.5);
}
.upd-check:disabled {
  opacity: 0.5;
  cursor: default;
}
.settings-item {
  margin-top: 2px;
}
.account {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  padding: 10px;
  border-radius: var(--radius-md);
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.06);
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
  min-width: 0;
}
.account:hover {
  background: rgba(255, 255, 255, 0.07);
  border-color: rgba(255, 255, 255, 0.12);
}
.avatar {
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
  border-radius: 50%;
  background: linear-gradient(135deg, #8ab4ff, #5a7bd8);
  display: grid;
  place-items: center;
  color: var(--accent-ink);
  font-weight: 700;
  font-size: 12px;
}
.who {
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.who .nm {
  font-size: 12px;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.who .st {
  margin-top: 2px;
  font-size: 10.5px;
  color: var(--ok);
  display: flex;
  align-items: center;
  gap: 5px;
}
.who .st::before {
  content: "";
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ok);
}
.who .st.off {
  color: var(--text-3);
}
.who .st.off::before {
  background: var(--text-3);
}
</style>
