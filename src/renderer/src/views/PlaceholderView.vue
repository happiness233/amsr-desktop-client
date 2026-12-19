<script setup lang="ts">
const props = defineProps<{ title: string }>()
const emit = defineEmits<{ (e: 'navigate', key: string): void }>()
</script>

<template>
  <div class="placeholder">
    <div class="glyph">{{ props.title.slice(0, 1) }}</div>
    <h1>{{ props.title }}</h1>
    <p>这个页面计划在后续阶段接入，先把全部页和播放链路做好。</p>
    <button type="button" class="btn" @click="emit('navigate', 'discover')">回到全部</button>
  </div>
</template>

<style scoped>
.placeholder {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 24px;
  gap: 8px;
}
.glyph {
  width: 64px;
  height: 64px;
  border-radius: 18px;
  display: grid;
  place-items: center;
  font-size: 26px;
  font-weight: 650;
  color: var(--accent-strong);
  background: linear-gradient(150deg, rgba(138, 180, 255, 0.18), rgba(255, 255, 255, 0.04));
  border: 1px solid rgba(255, 255, 255, 0.09);
  margin-bottom: 8px;
}
h1 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
}
p {
  margin: 0;
  font-size: 12.5px;
  color: var(--text-3);
}
.btn {
  margin-top: 10px;
  height: 34px;
  padding: 0 16px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-2);
  font-size: 12.5px;
  cursor: pointer;
  transition: all 0.15s;
}
.btn:hover {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.07);
}
</style>
