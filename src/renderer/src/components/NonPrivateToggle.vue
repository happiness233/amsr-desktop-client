<script setup lang="ts">
import { ICONS } from '../icons'
import { useSession } from '../composables/useSession'

const { state, toggleNonPrivate } = useSession()

async function toggle(): Promise<void> {
  await toggleNonPrivate(!state.nonPrivate)
}
</script>

<template>
  <button
    type="button"
    class="np-toggle"
    :class="{ on: state.nonPrivate }"
    :aria-pressed="state.nonPrivate"
    :title="
      state.nonPrivate
        ? '关闭非私人模式（恢复显示封面、标签、名称）'
        : '开启非私人模式（隐藏封面、标签、名称）'
    "
    @click="toggle"
  >
    <span class="np-ico" v-html="ICONS.eyeOff"></span>
    <span>非私人模式</span>
  </button>
</template>

<style scoped>
.np-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 11px;
  border-radius: 999px;
  font-size: 11px;
  color: var(--text-2);
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.08);
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s;
}
.np-toggle:hover {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.06);
}
.np-toggle.on {
  color: var(--accent-strong);
  background: rgba(138, 180, 255, 0.15);
  border-color: rgba(138, 180, 255, 0.4);
}
.np-ico {
  display: inline-flex;
  flex: 0 0 auto;
}
</style>
