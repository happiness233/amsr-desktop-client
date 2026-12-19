<script setup lang="ts">
import NonPrivateToggle from './NonPrivateToggle.vue'

defineProps<{ alwaysOnTop?: boolean }>()
const emit = defineEmits<{ (e: 'toggle-always-on-top'): void }>()

function minimize(): void {
  void window.api.window.minimize()
}
function toggleMaximize(): void {
  void window.api.window.toggleMaximize()
}
function close(): void {
  void window.api.window.close()
}
</script>

<template>
  <header class="titlebar">
    <div class="title-left">
      <div class="brand"><span class="dot"></span> HappiEar</div>
      <NonPrivateToggle class="title-np" />
    </div>
    <div class="win-controls">
      <button
        class="pin-btn"
        :class="{ on: alwaysOnTop }"
        :title="alwaysOnTop ? '取消窗口置顶' : '窗口置顶'"
        @click="emit('toggle-always-on-top')"
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 2.2v3.3a1.5 1.5 0 0 0 3 0V2.2M4.5 5.5V10M8 2.2v3.3a1.5 1.5 0 0 0 3 0V2.2M9.5 5.5V10"/>
        </svg>
      </button>
      <button title="最小化" @click="minimize">
        <svg width="12" height="12" viewBox="0 0 12 12"><path d="M2 6h8" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" /></svg>
      </button>
      <button title="最大化 / 还原" @click="toggleMaximize">
        <svg width="12" height="12" viewBox="0 0 12 12"><rect x="2.2" y="2.2" width="7.6" height="7.6" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.2" /></svg>
      </button>
      <button class="close" title="关闭" @click="close">
        <svg width="12" height="12" viewBox="0 0 12 12"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" /></svg>
      </button>
    </div>
  </header>
</template>

<style scoped>
.titlebar {
  position: relative;
  z-index: 3;
  height: 38px;
  flex: 0 0 38px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 10px 0 18px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
  -webkit-app-region: drag;
}
.title-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.title-np {
  -webkit-app-region: no-drag;
  display: inline-flex;
}
.title-np :deep(.np-toggle) {
  height: 24px;
  padding: 0 9px;
  font-size: 10.5px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.4px;
  color: var(--text-2);
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 12px rgba(138, 180, 255, 0.7);
}
.win-controls {
  display: flex;
  -webkit-app-region: no-drag;
}
.win-controls button {
  width: 40px;
  height: 30px;
  border: 0;
  background: transparent;
  color: var(--text-2);
  border-radius: 8px;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.win-controls button:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text);
}
.win-controls button.close:hover {
  background: #e5484d;
  color: #fff;
}
.win-controls button.pin-btn.on {
  color: var(--accent-strong);
  background: rgba(138, 180, 255, 0.14);
}
</style>
