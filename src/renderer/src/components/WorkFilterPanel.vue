<script setup lang="ts">
import { computed, ref } from 'vue'
import { ICONS } from '../icons'
import type { WorkFilter } from '../composables/useWorkFilters'
import { defaultWorkFilter, isWorkFilterActive } from '../composables/useWorkFilters'

const props = defineProps<{
  modelValue: WorkFilter
  total: number
  shown: number
}>()
const emit = defineEmits<{ (e: 'update:modelValue', value: WorkFilter): void }>()

const open = ref(false)
const active = computed(() => isWorkFilterActive(props.modelValue))

function patch(key: keyof WorkFilter, value: string): void {
  emit('update:modelValue', { ...props.modelValue, [key]: value } as WorkFilter)
}

function reset(): void {
  emit('update:modelValue', defaultWorkFilter())
}
</script>

<template>
  <div class="filter-panel" :class="{ open, active }">
    <button type="button" class="filter-toggle" @click="open = !open">
      <span class="filter-ico" v-html="ICONS.sort"></span>
      <span>组合筛选</span>
      <span v-if="active" class="filter-dot"></span>
      <span v-if="active" class="filter-count">{{ shown }}/{{ total }}</span>
      <span class="chev" :class="{ up: open }" v-html="ICONS.chevronDown"></span>
    </button>
    <div v-if="open" class="filter-body">
      <label class="fg">
        <span>评分</span>
        <select :value="modelValue.rating" @change="patch('rating', ($event.target as HTMLSelectElement).value)">
          <option value="all">全部</option>
          <option value="4">≥ 4.0</option>
          <option value="4.5">≥ 4.5</option>
          <option value="5">= 5.0</option>
        </select>
      </label>
      <label class="fg">
        <span>发布日期</span>
        <select :value="modelValue.date" @change="patch('date', ($event.target as HTMLSelectElement).value)">
          <option value="all">全部</option>
          <option value="30">近 30 天</option>
          <option value="90">近 90 天</option>
          <option value="365">近一年</option>
          <option value="older">更早 / 未知</option>
        </select>
      </label>
      <label class="fg">
        <span>收听状态</span>
        <select :value="modelValue.listened" @change="patch('listened', ($event.target as HTMLSelectElement).value)">
          <option value="all">全部</option>
          <option value="heard">已听过</option>
          <option value="unheard">未听过</option>
        </select>
      </label>
      <label class="fg">
        <span>我的评分</span>
        <select :value="modelValue.mine" @change="patch('mine', ($event.target as HTMLSelectElement).value)">
          <option value="all">全部</option>
          <option value="5">5 星</option>
          <option value="4">4 星</option>
          <option value="3">3 星</option>
          <option value="2">2 星</option>
          <option value="1">1 星</option>
          <option value="unrated">未评分</option>
        </select>
      </label>
      <label class="fg">
        <span>语言版本</span>
        <select :value="modelValue.lang" @change="patch('lang', ($event.target as HTMLSelectElement).value)">
          <option value="all">全部</option>
          <option value="zh-cn">简体中文</option>
          <option value="zh-tw">繁体中文</option>
          <option value="ja">日文</option>
          <option value="ko">韩文</option>
          <option value="other">其他</option>
        </select>
      </label>
      <button v-if="active" type="button" class="filter-reset" @click="reset">重置</button>
      <span class="filter-hint">筛选当前页结果</span>
    </div>
  </div>
</template>

<style scoped>
.filter-panel {
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.025);
}
.filter-panel.active {
  border-color: rgba(138, 180, 255, 0.3);
  background: rgba(138, 180, 255, 0.06);
}
.filter-toggle {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  padding: 0 10px;
  border: 0;
  background: transparent;
  color: var(--text-2);
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
}
.filter-ico {
  display: inline-flex;
  color: var(--text-3);
}
.filter-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #ff6b70;
}
.filter-count {
  color: var(--accent-strong);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}
.chev {
  display: inline-flex;
  transition: transform 0.15s;
}
.chev.up {
  transform: rotate(180deg);
}
.filter-body {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  padding: 8px 10px 11px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  flex-wrap: wrap;
}
.fg {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 10.5px;
  color: var(--text-3);
}
.fg select {
  height: 30px;
  min-width: 104px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(12, 16, 25, 0.75);
  color: var(--text-2);
  font-size: 11.5px;
  outline: none;
}
.filter-reset {
  height: 30px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid rgba(255, 120, 130, 0.25);
  background: rgba(255, 120, 130, 0.07);
  color: #ff9ea2;
  font-size: 11px;
  cursor: pointer;
}
.filter-hint {
  font-size: 10.5px;
  color: var(--text-3);
  padding-bottom: 6px;
}
</style>
