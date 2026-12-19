<script setup lang="ts">
import { computed } from 'vue'
import { ICONS } from '../icons'

const props = withDefaults(
  defineProps<{
    open: boolean
    mode: 'available' | 'installed'
    version: string
    currentVersion: string
    notes: string
    downloading?: boolean
    progress?: number
    downloaded?: boolean
  }>(),
  {
    downloading: false,
    progress: 0,
    downloaded: false
  }
)

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'update'): void
  (e: 'skip'): void
  (e: 'install'): void
}>()

const title = computed(() =>
  props.mode === 'installed' ? `已更新到 ${props.version || '新版本'}` : `发现新版本 ${props.version || ''}`
)
const subtitle = computed(() =>
  props.mode === 'installed'
    ? '本次更新内容'
    : `当前版本 ${props.currentVersion || '—'} · 是否现在更新？`
)
const notesText = computed(() => props.notes?.trim() || '本次没有记录更新说明。')

function onMaskClick(): void {
  emit('close')
}
</script>

<template>
  <Transition name="update-dialog">
    <div v-if="open" class="update-mask" @click.self="onMaskClick">
      <div class="update-modal" role="dialog" aria-modal="true">
        <div class="update-head">
          <div class="update-icon" v-html="mode === 'installed' ? ICONS.check : ICONS.refresh"></div>
          <div class="update-heading">
            <div class="update-title">{{ title }}</div>
            <div class="update-sub">{{ subtitle }}</div>
          </div>
          <button type="button" class="update-x" title="关闭" @click="emit('close')">
            <span v-html="ICONS.closeX"></span>
          </button>
        </div>

        <div class="update-body">
          <div class="notes-label">{{ mode === 'installed' ? '更新日志' : '更新内容' }}</div>
          <pre class="notes">{{ notesText }}</pre>
        </div>

        <div v-if="mode === 'available' && downloading" class="update-progress">
          <div class="update-progress-fill" :style="{ width: `${progress}%` }"></div>
          <span>下载中 {{ progress }}%</span>
        </div>

        <div class="update-foot">
          <template v-if="mode === 'installed'">
            <button type="button" class="btn-primary" @click="emit('close')">知道了</button>
          </template>
          <template v-else-if="downloaded">
            <button type="button" class="btn-ghost" @click="emit('close')">稍后</button>
            <button type="button" class="btn-primary" @click="emit('install')">重启并安装</button>
          </template>
          <template v-else>
            <button type="button" class="btn-ghost" @click="emit('skip')">跳过更新</button>
            <button type="button" class="btn-primary" :disabled="downloading" @click="emit('update')">
              {{ downloading ? '下载中…' : '立即更新' }}
            </button>
          </template>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.update-mask {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  padding: 40px;
  background: rgba(4, 6, 10, 0.72);
  backdrop-filter: blur(8px);
}
.update-modal {
  width: min(720px, 94vw);
  min-height: 420px;
  max-height: 88vh;
  display: flex;
  flex-direction: column;
  border-radius: 20px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(14, 18, 28, 0.98);
  box-shadow: 0 34px 100px rgba(0, 0, 0, 0.7);
  overflow: hidden;
}
.update-head {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 22px 24px 18px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}
.update-icon {
  width: 48px;
  height: 48px;
  flex: 0 0 48px;
  border-radius: 13px;
  display: grid;
  place-items: center;
  color: var(--accent-strong);
  background: rgba(138, 180, 255, 0.13);
  border: 1px solid rgba(138, 180, 255, 0.25);
}
.update-heading {
  flex: 1;
  min-width: 0;
}
.update-title {
  font-size: 18px;
  font-weight: 600;
  color: var(--text);
}
.update-sub {
  margin-top: 5px;
  font-size: 12.5px;
  color: var(--text-3);
}
.update-x {
  width: 26px;
  height: 26px;
  flex: 0 0 26px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--text-3);
  display: grid;
  place-items: center;
  cursor: pointer;
}
.update-x:hover {
  color: var(--text);
  background: rgba(255, 255, 255, 0.07);
}
.update-x :deep(svg) {
  width: 12px;
  height: 12px;
}
.update-body {
  flex: 1;
  padding: 22px 24px;
  overflow: auto;
}
.notes-label {
  font-size: 12px;
  color: var(--text-3);
  margin-bottom: 10px;
}
.notes {
  margin: 0;
  min-height: 210px;
  padding: 18px 20px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.07);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-2);
  font-family: inherit;
  font-size: 13.5px;
  line-height: 1.9;
  white-space: pre-wrap;
  word-break: break-word;
}
.update-progress {
  position: relative;
  height: 28px;
  margin: 0 24px 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.07);
  overflow: hidden;
  display: grid;
  place-items: center;
}
.update-progress-fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: rgba(138, 180, 255, 0.28);
  transition: width 0.2s;
}
.update-progress span {
  position: relative;
  font-size: 10.5px;
  color: var(--text-2);
}
.update-foot {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  padding: 18px 24px 20px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}
.btn-primary,
.btn-ghost {
  height: 38px;
  padding: 0 20px;
  border-radius: 10px;
  font-size: 13px;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.btn-primary {
  border: 0;
  background: var(--accent);
  color: var(--accent-ink);
  font-weight: 600;
}
.btn-primary:hover:not(:disabled) {
  background: var(--accent-strong);
}
.btn-primary:disabled {
  opacity: 0.55;
  cursor: default;
}
.btn-ghost {
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: transparent;
  color: var(--text-2);
}
.btn-ghost:hover {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.22);
}
.update-dialog-enter-active,
.update-dialog-leave-active {
  transition: opacity 0.16s, transform 0.16s;
}
.update-dialog-enter-from,
.update-dialog-leave-to {
  opacity: 0;
}
.update-dialog-enter-from .update-modal,
.update-dialog-leave-to .update-modal {
  transform: translateY(10px) scale(0.98);
}
</style>
