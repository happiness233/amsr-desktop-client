<script setup lang="ts">
import { ref, watch } from 'vue'
import { ICONS } from '../icons'

const props = defineProps<{
  open: boolean
  mode: 'create' | 'edit'
  initialName?: string
  initialDescription?: string
  initialPrivacy?: number
  submitting?: boolean
  error?: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'submit', payload: { name: string; description: string; privacy: number }): void
}>()

const name = ref('')
const description = ref('')
const privacy = ref(0)

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return
    name.value = props.initialName ?? ''
    description.value = props.initialDescription ?? ''
    privacy.value = props.initialPrivacy ?? 0
  },
  { immediate: true }
)

function submit(): void {
  const trimmed = name.value.trim()
  if (!trimmed || props.submitting) return
  emit('submit', {
    name: trimmed,
    description: description.value.trim(),
    privacy: privacy.value
  })
}
</script>

<template>
  <Transition name="modal">
    <div v-if="open" class="mask" @click.self="emit('close')">
      <div class="dialog" role="dialog" aria-modal="true">
        <div class="dialog-head">
          <h2>{{ mode === 'create' ? '新建播放列表' : '编辑播放列表' }}</h2>
          <button type="button" class="close-btn" title="关闭" @click="emit('close')">
            <span v-html="ICONS.closeX"></span>
          </button>
        </div>

        <div class="form">
          <label class="field">
            <span class="lbl">名称</span>
            <input
              v-model="name"
              class="input"
              type="text"
              maxlength="80"
              placeholder="给播放列表起个名字"
              spellcheck="false"
              @keyup.enter="submit"
            />
          </label>
          <label class="field">
            <span class="lbl">简介（可选）</span>
            <textarea
              v-model="description"
              class="input area"
              rows="3"
              maxlength="300"
              placeholder="写点描述…"
            ></textarea>
          </label>
          <div class="field">
            <span class="lbl">可见性</span>
            <div class="privacy-row">
              <button
                type="button"
                class="p-opt"
                :class="{ active: privacy === 0 }"
                @click="privacy = 0"
              >
                公开
              </button>
              <button
                type="button"
                class="p-opt"
                :class="{ active: privacy === 1 }"
                @click="privacy = 1"
              >
                私密
              </button>
            </div>
          </div>
        </div>

        <div v-if="error" class="err">{{ error }}</div>

        <div class="dialog-foot">
          <button type="button" class="btn-ghost" :disabled="submitting" @click="emit('close')">
            取消
          </button>
          <button
            type="button"
            class="btn-primary"
            :disabled="submitting || !name.trim()"
            @click="submit"
          >
            {{ submitting ? '保存中…' : '保存' }}
          </button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.mask {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(4, 6, 10, 0.62);
  backdrop-filter: blur(6px);
}
.dialog {
  width: 430px;
  max-width: 100%;
  border-radius: 16px;
  background: #11141b;
  border: 1px solid rgba(255, 255, 255, 0.1);
  box-shadow: 0 28px 70px rgba(0, 0, 0, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.05);
  padding: 18px 20px 16px;
}
.dialog-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}
.dialog-head h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--text);
}
.close-btn {
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-2);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
}
.close-btn:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--text);
}
.form {
  display: flex;
  flex-direction: column;
  gap: 13px;
}
.field {
  display: flex;
  flex-direction: column;
}
.lbl {
  margin-bottom: 6px;
  font-size: 11.5px;
  color: var(--text-2);
}
.input {
  width: 100%;
  padding: 0 12px;
  height: 36px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text);
  font-size: 12.5px;
  font-family: inherit;
  outline: none;
  transition: border-color 0.15s, background 0.15s;
}
.input::placeholder {
  color: var(--text-3);
}
.input:focus {
  border-color: rgba(138, 180, 255, 0.55);
  background: rgba(255, 255, 255, 0.055);
}
.input.area {
  height: auto;
  padding: 9px 12px;
  line-height: 1.6;
  resize: vertical;
  min-height: 70px;
}
.privacy-row {
  display: flex;
  gap: 8px;
}
.p-opt {
  height: 32px;
  padding: 0 18px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(255, 255, 255, 0.035);
  color: var(--text-2);
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s;
}
.p-opt:hover {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.2);
}
.p-opt.active {
  background: var(--accent);
  color: var(--accent-ink);
  border-color: transparent;
  font-weight: 600;
}
.err {
  margin-top: 12px;
  padding: 8px 11px;
  border-radius: 9px;
  border: 1px solid rgba(255, 120, 130, 0.22);
  background: rgba(255, 120, 130, 0.08);
  color: #ff9ea2;
  font-size: 12px;
  line-height: 1.5;
}
.dialog-foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 18px;
}
.btn-ghost,
.btn-primary {
  height: 34px;
  padding: 0 16px;
  border-radius: 10px;
  font-size: 12.5px;
  cursor: pointer;
}
.btn-ghost {
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: transparent;
  color: var(--text-2);
}
.btn-ghost:hover:not(:disabled) {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.2);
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
.btn-ghost:disabled,
.btn-primary:disabled {
  opacity: 0.5;
  cursor: default;
}
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.18s;
}
.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
</style>
