<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { dismissStuck, retryLoad, usePlayer } from '../composables/usePlayer'

const emit = defineEmits<{ (e: 'open-settings'): void }>()
const player = usePlayer()
const ps = player.state
const open = ref(false)
const checking = ref(false)
const proxyMode = ref('')
const checkResult = ref<{ ok: boolean; message: string } | null>(null)
const dismissed = ref(false)

/** 当前正在加载的音频地址（用于检测音频源是否可达，而不是只检测 API 域名） */
const currentMediaUrl = computed(() => {
  const cur = ps.current
  if (!cur) return ''
  return ps.usingLow && cur.lowUrl ? cur.lowUrl : cur.streamUrl || cur.lowUrl || ''
})

watch(
  () => ps.stuck,
  (stuck) => {
    if (stuck && !dismissed.value) {
      open.value = true
      void runCheck()
    }
  }
)
// 每次开始新的媒体加载时重置「忽略」状态，只屏蔽当前这一次卡顿提醒
watch(
  () => ps.loading,
  (loading) => {
    if (loading) dismissed.value = false
  }
)

/** 自动检测音频源在直连与代理线路下是否可达，给出针对性提示 */
async function runCheck(): Promise<void> {
  checking.value = true
  checkResult.value = null
  try {
    const cfg = await window.api.settings.get()
    const mode = cfg.proxyMode === 'auto' ? 'system' : cfg.proxyMode
    proxyMode.value = mode
    const url = currentMediaUrl.value
    if (/^https?:\/\//i.test(url)) {
      // 检测音频源本身：API 能连通不代表音频 CDN 在当前代理节点上可用
      const info = await window.api.media.probe(url)
      checkResult.value = { ok: info.ok, message: info.message }
    } else {
      const r = await window.api.proxy.test(mode)
      checkResult.value = { ok: r.ok, message: r.message }
    }
  } catch {
    checkResult.value = { ok: false, message: '音频源检测失败，请到设置中手动测试' }
  } finally {
    checking.value = false
  }
}

function close(markDismissed: boolean): void {
  open.value = false
  dismissStuck()
  if (markDismissed) dismissed.value = true
}

function retry(): void {
  close(false)
  retryLoad()
}

function goSettings(): void {
  close(false)
  emit('open-settings')
}
</script>

<template>
  <Transition name="stuck">
    <div v-if="open" class="stuck-mask" @click.self="close(true)">
      <div class="stuck-modal">
        <div class="stuck-head">
          <span class="stuck-icon">!</span>
          <div>
            <h2>音频加载超时</h2>
            <p>已持续加载较长时间，仍未获取到数据</p>
          </div>
        </div>
        <div class="stuck-body">
          <p>当前音频会<strong>先尝试直连</strong>，直连不通会自动改走代理。两条线路都拿不到数据，通常是代理节点无法访问音频源或节点拥塞。</p>
          <div class="check-box" :class="{ ok: checkResult?.ok, fail: checkResult && !checkResult.ok }">
            <template v-if="checking">
              <span class="spinner"></span>
              <span>正在检测音频源线路…</span>
            </template>
            <template v-else-if="checkResult">
              <span class="dot"></span>
              <span>{{ checkResult.message }}</span>
            </template>
          </div>
          <p class="tip">
            在代理软件中切换节点后点「重试播放」：会断开旧连接、重新探测线路并重新获取音频地址；
            若仍失败，可到「设置 → 网络代理」测试代理或切换模式。
          </p>
        </div>
        <div class="stuck-foot">
          <button type="button" class="btn-ghost" @click="close(true)">忽略本次</button>
          <button type="button" class="btn-ghost" @click="goSettings">去设置</button>
          <button type="button" class="btn-primary" @click="retry">重试播放</button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.stuck-mask {
  position: fixed;
  inset: 0;
  z-index: 96;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(4, 6, 10, 0.7);
  backdrop-filter: blur(6px);
}
.stuck-modal {
  width: min(480px, 100%);
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(14, 18, 28, 0.98);
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.62);
  overflow: hidden;
}
.stuck-head {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 20px 22px 16px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}
.stuck-icon {
  width: 38px;
  height: 38px;
  flex: 0 0 38px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  font-size: 20px;
  font-weight: 600;
  color: #ffcf8a;
  background: rgba(255, 190, 100, 0.12);
  border: 1px solid rgba(255, 190, 100, 0.3);
}
.stuck-head h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 500;
  color: var(--text);
}
.stuck-head p {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--text-3);
}
.stuck-body {
  padding: 18px 22px;
  font-size: 13px;
  line-height: 1.8;
  color: var(--text-2);
}
.stuck-body p {
  margin: 0 0 14px;
}
.stuck-body strong {
  color: var(--text);
  font-weight: 500;
}
.check-box {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 38px;
  padding: 9px 14px;
  border-radius: 10px;
  border: 1px solid rgba(138, 180, 255, 0.25);
  background: rgba(138, 180, 255, 0.08);
  color: var(--accent-strong);
  font-size: 12px;
  margin-bottom: 14px;
}
.check-box.ok {
  border-color: rgba(110, 231, 183, 0.3);
  background: rgba(110, 231, 183, 0.08);
  color: var(--ok);
}
.check-box.fail {
  border-color: rgba(255, 158, 162, 0.3);
  background: rgba(255, 158, 162, 0.08);
  color: #ff9ea2;
}
.spinner {
  width: 13px;
  height: 13px;
  flex: 0 0 13px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}
.dot {
  width: 7px;
  height: 7px;
  flex: 0 0 7px;
  border-radius: 50%;
  background: currentColor;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.stuck-body .tip {
  margin: 0;
  font-size: 12px;
  color: var(--text-3);
}
.stuck-foot {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  padding: 14px 22px 18px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}
.btn-ghost,
.btn-primary {
  height: 36px;
  padding: 0 16px;
  border-radius: 9px;
  font-size: 12.5px;
  cursor: pointer;
  transition: background 0.15s;
}
.btn-ghost {
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: transparent;
  color: var(--text-2);
}
.btn-ghost:hover {
  background: rgba(255, 255, 255, 0.06);
}
.btn-primary {
  border: 1px solid rgba(138, 180, 255, 0.45);
  background: rgba(138, 180, 255, 0.18);
  color: var(--text);
}
.btn-primary:hover {
  background: rgba(138, 180, 255, 0.3);
}
.stuck-enter-active,
.stuck-leave-active {
  transition: opacity 0.2s;
}
.stuck-enter-from,
.stuck-leave-to {
  opacity: 0;
}
</style>
