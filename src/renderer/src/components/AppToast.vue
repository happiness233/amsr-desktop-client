<script setup lang="ts">
defineProps<{ text: string }>()
</script>

<template>
  <Transition name="app-toast">
    <div v-if="text" class="app-toast" role="status">{{ text }}</div>
  </Transition>
</template>

<style scoped>
.app-toast {
  position: fixed;
  left: 50%;
  bottom: 116px;
  transform: translateX(-50%);
  z-index: 80;
  max-width: 72vw;
  padding: 8px 16px;
  border-radius: 10px;
  font-size: 12px;
  color: var(--text);
  background: rgba(15, 19, 28, 0.94);
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 14px 34px rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(16px);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.app-toast-enter-active,
.app-toast-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}
.app-toast-enter-from,
.app-toast-leave-to {
  opacity: 0;
  transform: translate(-50%, 6px);
}
</style>
