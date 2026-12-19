<script setup lang="ts">
import { ref, watch } from 'vue'
import type { WorkItem, WorkNote } from '../../../shared/types'
import { ICONS } from '../icons'

const props = defineProps<{
  open: boolean
  work: WorkItem | null
  note: WorkNote | null
}>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save', rating: number | null, text: string): void
  (e: 'remove'): void
}>()

const rating = ref<number | null>(null)
const text = ref('')

watch(
  () => props.open,
  (open) => {
    if (!open) return
    rating.value = props.note?.rating ?? null
    text.value = props.note?.text ?? ''
  }
)
</script>

<template>
  <Transition name="note">
    <div v-if="open && work" class="note-mask" @click.self="emit('close')">
      <div class="note-modal" role="dialog" aria-modal="true">
        <div class="note-head">
          <div>
            <div class="note-title">评分与备注</div>
            <div class="note-sub">{{ work.title }}</div>
          </div>
          <button type="button" class="note-x" title="关闭" @click="emit('close')">
            <span v-html="ICONS.closeX"></span>
          </button>
        </div>

        <div class="note-body">
          <div class="field-label">我的评分</div>
          <div class="stars">
            <button
              v-for="n in 5"
              :key="n"
              type="button"
              :class="{ on: rating !== null && n <= rating }"
              :title="`${n} 星`"
              @click="rating = rating === n ? null : n"
            >
              ★
            </button>
            <span class="star-hint">{{ rating ? `${rating} 星` : '未评分' }}</span>
          </div>

          <div class="field-label">本机备注</div>
          <textarea v-model="text" class="textarea" rows="4" placeholder="写点只有自己能看到的备注…"></textarea>
          <div class="hint">备注只保存在本机，不会上传；评分会同步到网站收藏。</div>
        </div>

        <div class="note-foot">
          <button v-if="note" type="button" class="btn-danger" @click="emit('remove')">清除</button>
          <button type="button" class="btn-ghost" @click="emit('close')">取消</button>
          <button type="button" class="btn-primary" @click="emit('save', rating, text.trim())">保存</button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.note-mask {
  position: fixed;
  inset: 0;
  z-index: 70;
  display: grid;
  place-items: center;
  padding: 30px;
  background: rgba(4, 6, 10, 0.66);
  backdrop-filter: blur(6px);
}
.note-modal {
  width: min(460px, 100%);
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(14, 18, 28, 0.97);
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.6);
  overflow: hidden;
}
.note-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 18px 13px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}
.note-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
}
.note-sub {
  margin-top: 4px;
  font-size: 11.5px;
  color: var(--text-3);
  max-width: 340px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.note-x {
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-3);
  cursor: pointer;
}
.note-x :deep(svg) {
  width: 12px;
  height: 12px;
}
.note-body {
  padding: 16px 18px;
}
.field-label {
  margin-bottom: 8px;
  font-size: 11.5px;
  color: var(--text-2);
}
.stars {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 18px;
}
.stars button {
  width: 28px;
  height: 28px;
  border: 0;
  background: transparent;
  color: rgba(255, 255, 255, 0.18);
  font-size: 22px;
  line-height: 28px;
  cursor: pointer;
}
.stars button.on {
  color: #ffbe64;
}
.star-hint {
  margin-left: 8px;
  font-size: 11px;
  color: var(--text-3);
}
.textarea {
  width: 100%;
  padding: 10px 12px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.035);
  color: var(--text);
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1.6;
  outline: none;
  resize: vertical;
}
.hint {
  margin-top: 8px;
  font-size: 10.5px;
  color: var(--text-3);
}
.note-foot {
  display: flex;
  justify-content: flex-end;
  gap: 9px;
  padding: 14px 18px 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}
.btn-primary,
.btn-ghost,
.btn-danger {
  height: 32px;
  padding: 0 13px;
  border-radius: 8px;
  font-size: 11.5px;
  cursor: pointer;
}
.btn-primary {
  border: 0;
  background: var(--accent);
  color: var(--accent-ink);
}
.btn-ghost {
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: transparent;
  color: var(--text-2);
}
.btn-danger {
  margin-right: auto;
  border: 1px solid rgba(255, 120, 130, 0.25);
  background: rgba(255, 120, 130, 0.07);
  color: #ff9ea2;
}
.note-enter-active,
.note-leave-active {
  transition: opacity 0.15s;
}
.note-enter-from,
.note-leave-to {
  opacity: 0;
}
</style>
