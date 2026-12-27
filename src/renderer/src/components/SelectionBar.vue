<script setup lang="ts">
import { ICONS } from '../icons'

const props = withDefaults(
  defineProps<{
    count: number
    total: number
    allSelected: boolean
    busy: boolean
    progressDone: number
    progressTotal: number
    /** 主按钮动作文案，例如「加入我的收藏」「取消收藏」 */
    actionLabel?: string
    /** 处理中文案前缀，例如「加入中」「取消中」 */
    busyLabel?: string
    /** 危险操作样式（取消收藏等） */
    danger?: boolean
    /** 附加操作按钮文案（如「加入歌单…」），不传则不显示 */
    extraLabel?: string
  }>(),
  {
    actionLabel: '加入我的收藏',
    busyLabel: '加入中',
    danger: false,
    extraLabel: ''
  }
)

const emit = defineEmits<{
  (e: 'toggle-all'): void
  (e: 'clear'): void
  (e: 'confirm'): void
  (e: 'extra'): void
  (e: 'exit'): void
}>()
</script>

<template>
  <div class="sel-bar">
    <div class="sel-info">
      <span class="sel-ico" v-html="ICONS.heart"></span>
      <span class="sel-text">
        多选模式 · 已选 <b>{{ props.count }}</b> 部
        <span class="sel-sub">（点卡片可单选，也可勾选多部）</span>
      </span>
    </div>
    <div class="sel-actions">
      <button type="button" class="sel-btn" :disabled="props.busy || props.total === 0" @click="emit('toggle-all')">
        {{ props.allSelected ? '取消全选' : '全选本页' }}
      </button>
      <button type="button" class="sel-btn" :disabled="props.busy || props.count === 0" @click="emit('clear')">
        清空
      </button>
      <button
        v-if="props.extraLabel"
        type="button"
        class="sel-btn"
        :disabled="props.busy || props.count === 0"
        @click="emit('extra')"
      >
        {{ props.extraLabel }}
      </button>
      <button
        type="button"
        class="sel-primary"
        :class="{ danger: props.danger }"
        :disabled="props.busy || props.count === 0"
        @click="emit('confirm')"
      >
        {{
          props.busy
            ? `${props.busyLabel}… ${props.progressDone}/${props.progressTotal}`
            : `${props.actionLabel}（${props.count}）`
        }}
      </button>
      <button type="button" class="sel-btn" :disabled="props.busy" @click="emit('exit')">完成</button>
    </div>
  </div>
</template>

<style scoped>
.sel-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 14px;
  padding: 10px 14px;
  border-radius: var(--radius-md);
  border: 1px solid rgba(138, 180, 255, 0.32);
  background: linear-gradient(135deg, rgba(138, 180, 255, 0.13), rgba(138, 180, 255, 0.04));
  backdrop-filter: blur(18px);
}
.sel-info {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 12px;
  color: var(--text-2);
}
.sel-ico {
  display: inline-flex;
  color: var(--accent-strong);
}
.sel-ico :deep(svg) {
  width: 14px;
  height: 14px;
}
.sel-text b {
  color: var(--accent-strong);
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}
.sel-sub {
  color: var(--text-3);
  font-size: 11px;
}
.sel-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.sel-btn,
.sel-primary {
  height: 28px;
  padding: 0 11px;
  border-radius: 999px;
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s;
}
.sel-btn {
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-2);
}
.sel-btn:hover:not(:disabled) {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.24);
  background: rgba(255, 255, 255, 0.07);
}
.sel-primary {
  border: 0;
  background: var(--accent);
  color: var(--accent-ink);
  font-weight: 600;
  padding: 0 14px;
}
.sel-primary:hover:not(:disabled) {
  background: var(--accent-strong);
}
.sel-primary.danger {
  background: #e5484d;
  color: #fff;
}
.sel-primary.danger:hover:not(:disabled) {
  background: #f05a5f;
}
.sel-btn:disabled,
.sel-primary:disabled {
  opacity: 0.45;
  cursor: default;
}
</style>
