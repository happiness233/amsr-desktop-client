<script setup lang="ts">
import { onMounted, ref } from 'vue'

const emit = defineEmits<{ (e: 'done'): void }>()
const open = ref(false)
const probing = ref(false)
const probeText = ref('')
const probeResult = ref<{ ok: boolean; message: string } | null>(null)

onMounted(async () => {
  try {
    const cfg = await window.api.settings.get()
    if (!cfg.proxyGuideShown) {
      open.value = true
      void runProbe()
    }
  } catch {
    // 读配置失败时不打扰用户
  }
})

/** 自动探测直连，失败则回退系统代理并展示结果 */
async function runProbe(): Promise<void> {
  probing.value = true
  probeText.value = '正在检测网络连接（直连重试中）…'
  probeResult.value = null
  try {
    const r = await window.api.proxy.probeAuto()
    probeResult.value = { ok: r.ok, message: r.message }
  } catch {
    probeResult.value = { ok: false, message: '网络检测失败，请稍后在设置中测试' }
  } finally {
    probing.value = false
    probeText.value = ''
  }
}

async function dismiss(): Promise<void> {
  open.value = false
  try {
    await window.api.settings.save({ proxyGuideShown: true })
  } catch {
    // 写入失败下次可能再提示，不影响使用
  }
  emit('done')
}
</script>

<template>
  <Transition name="guide">
    <div v-if="open" class="guide-mask" @click.self="dismiss">
      <div class="guide-modal">
        <div class="guide-head">
          <span class="guide-icon">!</span>
          <div>
            <h2>首次使用说明</h2>
            <p>关于网络代理（VPN）</p>
          </div>
        </div>
        <div class="guide-body">
          <p>
            使用本软件需要能够访问原网站服务端。根据你所在的网络环境，
            <strong>可能需要开启代理（VPN）</strong>才能正常获取作品、播放和搜索。
          </p>
          <div class="notice-box">
            <span class="notice-tag">请注意</span>
            这是<strong>原网站服务端</strong>的访问要求，<strong>并非 HappiEar 软件本身需要代理</strong>。
            软件只是读取该网站的数据，不会通过代理上传你的任何信息。
          </div>
          <div class="probe-box" :class="{ ok: probeResult?.ok, fail: probeResult && !probeResult.ok }">
            <template v-if="probing">
              <span class="probe-spinner"></span>
              <span>{{ probeText }}</span>
            </template>
            <template v-else-if="probeResult">
              <span class="probe-dot"></span>
              <span>{{ probeResult.message }}</span>
            </template>
          </div>
          <p class="tip">
            软件已自动检测：直连可用则无需设置；直连失败时会自动切换到系统代理。
            如需手动指定，可在「设置 → 网络代理」中调整。
          </p>
        </div>
        <div class="guide-foot">
          <button type="button" class="btn-primary" @click="dismiss">我知道了</button>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.guide-mask {
  position: fixed;
  inset: 0;
  z-index: 95;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(4, 6, 10, 0.7);
  backdrop-filter: blur(6px);
}
.guide-modal {
  width: min(520px, 100%);
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(14, 18, 28, 0.98);
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.62);
  overflow: hidden;
}
.guide-head {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 20px 22px 16px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.07);
}
.guide-icon {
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
.guide-head h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 500;
  color: var(--text);
}
.guide-head p {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--text-3);
}
.guide-body {
  padding: 18px 22px;
  font-size: 13px;
  line-height: 1.8;
  color: var(--text-2);
}
.guide-body p {
  margin: 0 0 14px;
}
.guide-body strong {
  color: var(--text);
  font-weight: 500;
}
.notice-box {
  position: relative;
  padding: 14px 16px;
  border-radius: 10px;
  border: 1px solid rgba(255, 190, 100, 0.28);
  background: rgba(255, 190, 100, 0.08);
  margin-bottom: 14px;
}
.notice-tag {
  display: inline-block;
  margin-right: 8px;
  padding: 1px 7px;
  border-radius: 5px;
  font-size: 10.5px;
  color: #ffcf8a;
  background: rgba(255, 190, 100, 0.16);
}
.probe-box {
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
.probe-box.ok {
  border-color: rgba(110, 231, 183, 0.3);
  background: rgba(110, 231, 183, 0.08);
  color: var(--ok);
}
.probe-box.fail {
  border-color: rgba(255, 158, 162, 0.3);
  background: rgba(255, 158, 162, 0.08);
  color: #ff9ea2;
}
.probe-spinner {
  width: 13px;
  height: 13px;
  flex: 0 0 13px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}
.probe-dot {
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
.guide-body .tip {
  margin: 0;
  font-size: 12px;
  color: var(--text-3);
}
.guide-foot {
  display: flex;
  justify-content: flex-end;
  padding: 14px 22px 18px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}
.btn-primary {
  height: 36px;
  padding: 0 18px;
  border-radius: 9px;
  border: 1px solid rgba(138, 180, 255, 0.45);
  background: rgba(138, 180, 255, 0.18);
  color: var(--text);
  font-size: 12.5px;
  cursor: pointer;
  transition: background 0.15s;
}
.btn-primary:hover {
  background: rgba(138, 180, 255, 0.3);
}
.guide-enter-active,
.guide-leave-active {
  transition: opacity 0.2s;
}
.guide-enter-from,
.guide-leave-to {
  opacity: 0;
}
</style>
