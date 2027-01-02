<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { formatShortcut } from '../../../shared/shortcuts'
import type { HostSpeedResult, ShortcutFailure, ShortcutsConfig } from '../../../shared/types'
import { useSession } from '../composables/useSession'
import { emitHostChanged, emitHostChanging } from '../composables/useHostChange'
import { isNetworkError } from '../utils/network'
import { ICONS } from '../icons'
import NetworkErrorHint from '../components/NetworkErrorHint.vue'

const { state, loadSettings, refreshSession, applyHostSwitch, verifyHostKeepingLogin } =
  useSession()

const host = ref('')
/** 域名模式：single 单域名 / multi 多域名（逐个验证） */
const hostMode = ref<'single' | 'multi'>('single')
/** 多域名候选，按行输入 */
const hostListText = ref('')
const name = ref('')
const password = ref('')
const submitting = ref(false)
const notice = ref<{ type: 'ok' | 'err'; text: string } | null>(null)
/** 账号状态卡内的校验/登录成功提示，替代原先显示在登录表单下方的大绿条 */
const statusNotice = ref<{ type: 'ok' | 'err'; text: string } | null>(null)
const extraNotice = ref<{ type: 'ok' | 'err'; text: string } | null>(null)

/** 左侧快捷跳转目录 */
const settingsEl = ref<HTMLElement | null>(null)
const navItems = [
  { id: 'sec-status', label: '账号状态' },
  { id: 'sec-account', label: '服务器与登录' },
  { id: 'sec-proxy', label: '网络代理' },
  { id: 'sec-lyric', label: '歌词设置' },
  { id: 'sec-window', label: '窗口与托盘' },
  { id: 'sec-perf', label: '性能' },
  { id: 'sec-shortcuts', label: '全局快捷键' },
  { id: 'sec-blacklist', label: '黑名单' },
  { id: 'sec-backup', label: '备份与恢复' }
]
const activeNav = ref(navItems[0].id)
let scrollTick = 0

function jumpTo(id: string): void {
  activeNav.value = id
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function onSettingsScroll(): void {
  if (scrollTick) return
  scrollTick = requestAnimationFrame(() => {
    scrollTick = 0
    const root = settingsEl.value
    if (!root) return
    let current = navItems[0].id
    for (const item of navItems) {
      const el = document.getElementById(item.id)
      if (el && el.getBoundingClientRect().top - root.getBoundingClientRect().top <= 90) {
        current = item.id
      }
    }
    activeNav.value = current
  })
}

const blackWorksText = ref('')
const blackTagsText = ref('')

const closeToTray = ref(true)
const gpuAcceleration = ref(true)
const proxyMode = ref<'auto' | 'direct' | 'system' | 'manual'>('auto')
const proxyUrl = ref('')
/** 手动代理端口：本机代理地址固定为 http://127.0.0.1:端口，只需填端口 */
const proxyPort = ref('7890')
/** true = 自行输入完整地址；false = 固定前缀只填端口 */
const proxyUseFullUrl = ref(false)
const proxyNotice = ref<{ type: 'ok' | 'err'; text: string } | null>(null)
const proxyBusy = ref(false)

/** 歌词配色 */
const DEFAULT_LYRIC_COLOR = '#a9c6ff'
const DEFAULT_LYRIC_NEXT = '#b9c2d0'
const lyricColor = ref(DEFAULT_LYRIC_COLOR)
const lyricNextColor = ref(DEFAULT_LYRIC_NEXT)
const lyricBgOpacity = ref(58)
const lyricFontSize = ref(21)
const lyricAutoShow = ref(true)
const lyricPresets = [
  { color: '#a9c6ff', next: '#b9c2d0', label: '默认蓝' },
  { color: '#ff9e6e', next: '#d8b9a6', label: '暖橙' },
  { color: '#6ee7b7', next: '#a7c9ba', label: '青绿' },
  { color: '#f472b6', next: '#d7a9c4', label: '粉色' },
  { color: '#fbbf24', next: '#d9c39a', label: '金黄' },
  { color: '#ffffff', next: '#b9c2d0', label: '纯白' }
]
const lyricNotice = ref<{ type: 'ok' | 'err'; text: string } | null>(null)

/** 判断是否非本机代理地址（需切换到完整地址输入） */
function isNonLocalProxy(url: string): boolean {
  const value = (url || '').trim()
  if (!value) return false
  try {
    const u = new URL(value)
    return !['127.0.0.1', 'localhost', '::1'].includes(u.hostname)
  } catch {
    return true
  }
}

/** 从已保存地址解析端口；仅本机地址拆分，其他地址保留完整值 */
function parseProxyPort(url: string): string {
  const value = (url || '').trim()
  if (!value) return '7890'
  try {
    const u = new URL(value)
    if (['127.0.0.1', 'localhost', '::1'].includes(u.hostname) && u.port) return u.port
  } catch {
    // 忽略
  }
  return '7890'
}

/** 端口拼成完整的本机代理地址 */
function buildManualProxyUrl(): string {
  const port = proxyPort.value.trim()
  return port ? `http://127.0.0.1:${port}` : ''
}

/** 切换「固定端口 / 完整地址」输入方式，双向同步当前值 */
function toggleProxyInputMode(): void {
  if (proxyUseFullUrl.value) {
    // 切回固定端口：从完整地址里提取端口
    proxyUseFullUrl.value = false
    proxyPort.value = parseProxyPort(proxyUrl.value)
  } else {
    // 切到完整地址：用端口拼出地址作为初值
    proxyUseFullUrl.value = true
    proxyUrl.value = buildManualProxyUrl()
  }
}

const shortcutNotice = ref<{ type: 'ok' | 'err'; text: string } | null>(null)
const shortcutFailures = ref<ShortcutFailure[]>([])
const shortcutBusy = ref(false)
const shortcuts = reactive<ShortcutsConfig>({
  togglePlay: '',
  prev: '',
  next: '',
  toggleLyric: '',
  toggleWindow: ''
})
const shortcutFields: { key: keyof ShortcutsConfig; label: string }[] = [
  { key: 'togglePlay', label: '播放 / 暂停' },
  { key: 'prev', label: '上一首' },
  { key: 'next', label: '下一首' },
  { key: 'toggleLyric', label: '桌面歌词开关' },
  { key: 'toggleWindow', label: '显示 / 隐藏主窗口' }
]

/** 正在录制的快捷键字段，null 表示未录制 */
const recordingKey = ref<keyof ShortcutsConfig | null>(null)

/** 把键盘事件转换成 Electron accelerator 字符串；返回 null 表示仅按了修饰键/需忽略 */
function keyToAccelerator(e: KeyboardEvent): string | null {
  const code = e.code
  // Esc 取消录制、Backspace 清空，由调用方处理
  if (code === 'Escape' || code === 'Backspace') return null

  const mods: string[] = []
  if (e.ctrlKey) mods.push('Ctrl')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  if (e.metaKey) mods.push('Super')

  // 单独按下修饰键时不完成录制，等按下实际键
  if (
    ['ControlLeft', 'ControlRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight', 'MetaLeft', 'MetaRight'].includes(code)
  ) {
    return null
  }

  let key: string
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3)
  else if (/^Digit[0-9]$/.test(code)) key = code.slice(5)
  else if (/^Numpad[0-9]$/.test(code)) key = `num${code.slice(6)}`
  else if (/^F([1-9]|1[0-2])$/.test(code)) key = code
  else {
    const named: Record<string, string> = {
      Space: 'Space',
      ArrowLeft: 'Left',
      ArrowRight: 'Right',
      ArrowUp: 'Up',
      ArrowDown: 'Down',
      Enter: 'Return',
      Escape: 'Escape',
      Tab: 'Tab',
      Backspace: 'Backspace',
      Delete: 'Delete',
      Insert: 'Insert',
      Home: 'Home',
      End: 'End',
      PageUp: 'PageUp',
      PageDown: 'PageDown',
      Minus: '-',
      Equal: '=',
      BracketLeft: '[',
      BracketRight: ']',
      Semicolon: ';',
      Quote: "'",
      Comma: ',',
      Period: '.',
      Slash: '/',
      Backslash: '\\',
      Backquote: '`'
    }
    key = named[code] ?? e.key.toUpperCase()
  }
  return [...mods, key].join('+')
}

function startRecording(key: keyof ShortcutsConfig): void {
  recordingKey.value = key
}

function onRecordKeydown(e: KeyboardEvent, key: keyof ShortcutsConfig): void {
  if (recordingKey.value !== key) return
  e.preventDefault()
  e.stopPropagation()
  if (e.code === 'Escape') {
    recordingKey.value = null
    return
  }
  if (e.code === 'Backspace') {
    shortcuts[key] = ''
    recordingKey.value = null
    return
  }
  const acc = keyToAccelerator(e)
  if (!acc) return
  shortcuts[key] = acc
  recordingKey.value = null
}

async function loadExtraSettings(): Promise<void> {
  try {
    const c = await window.api.settings.get()
    blackWorksText.value = c.blackWorks.join('\n')
    blackTagsText.value = c.blackTags.join('\n')
    closeToTray.value = c.closeToTray
    gpuAcceleration.value = c.gpuAcceleration
    hostMode.value = c.hostMode === 'multi' ? 'multi' : 'single'
    hostListText.value = (c.apiHosts ?? []).join('\n') || c.host
    proxyMode.value = c.proxyMode
    proxyUrl.value = c.proxyUrl
    proxyPort.value = parseProxyPort(c.proxyUrl)
    // 非本机地址（含自定义协议）自动切到完整地址输入
    proxyUseFullUrl.value = isNonLocalProxy(c.proxyUrl)
    lyricColor.value = c.lyricColor
    lyricNextColor.value = c.lyricNextColor
    lyricBgOpacity.value = c.lyricBgOpacity
    lyricFontSize.value = c.lyricFontSize ?? 21
    lyricAutoShow.value = c.lyricAutoShow !== false
    shortcuts.togglePlay = c.shortcuts.togglePlay
    shortcuts.prev = c.shortcuts.prev
    shortcuts.next = c.shortcuts.next
    shortcuts.toggleLyric = c.shortcuts.toggleLyric
    shortcuts.toggleWindow = c.shortcuts.toggleWindow
  } catch {
    // 忽略加载失败
  }
}

async function saveProxy(): Promise<void> {
  if (proxyBusy.value) return
  proxyBusy.value = true
  proxyNotice.value = null
  try {
    if (proxyMode.value === 'manual') {
      if (proxyUseFullUrl.value) {
        const value = proxyUrl.value.trim()
        if (!/^https?:\/\//i.test(value)) {
          proxyNotice.value = { type: 'err', text: '完整地址需以 http:// 或 https:// 开头' }
          return
        }
        try {
          new URL(value)
        } catch {
          proxyNotice.value = { type: 'err', text: '代理地址格式不正确' }
          return
        }
      } else {
        const port = proxyPort.value.trim()
        if (!/^\d{2,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
          proxyNotice.value = { type: 'err', text: '请输入有效端口（1-65535）' }
          return
        }
        proxyUrl.value = buildManualProxyUrl()
      }
    }
    const c = await window.api.settings.save({ proxyMode: proxyMode.value, proxyUrl: proxyUrl.value })
    proxyMode.value = c.proxyMode
    proxyUrl.value = c.proxyUrl
    proxyPort.value = parseProxyPort(c.proxyUrl)
    proxyUseFullUrl.value = isNonLocalProxy(c.proxyUrl)
    proxyNotice.value = { type: 'ok', text: '代理设置已保存并生效' }
  } catch (e) {
    proxyNotice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  } finally {
    proxyBusy.value = false
  }
}

async function saveLyricStyle(): Promise<void> {
  lyricNotice.value = null
  try {
    await window.api.lyric.setStyle({
      color: lyricColor.value,
      nextColor: lyricNextColor.value,
      bgOpacity: lyricBgOpacity.value,
      fontSize: lyricFontSize.value
    })
    lyricNotice.value = { type: 'ok', text: '歌词设置已保存并实时生效' }
  } catch (e) {
    lyricNotice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  }
}

async function toggleLyricAutoShow(): Promise<void> {
  lyricNotice.value = null
  const next = !lyricAutoShow.value
  lyricAutoShow.value = next
  try {
    const c = await window.api.settings.save({ lyricAutoShow: next })
    lyricAutoShow.value = c.lyricAutoShow
    lyricNotice.value = {
      type: 'ok',
      text: c.lyricAutoShow
        ? '已开启：开始播放时自动显示桌面歌词'
        : '已关闭：桌面歌词需要手动打开'
    }
  } catch (e) {
    lyricAutoShow.value = !next
    lyricNotice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  }
}

function applyLyricPreset(preset: { color: string; next: string }): void {
  lyricColor.value = preset.color
  lyricNextColor.value = preset.next
  void saveLyricStyle()
}

async function resetLyricWindowSize(): Promise<void> {
  try {
    await window.api.lyric.resize(920, 150)
    lyricNotice.value = { type: 'ok', text: '桌面歌词窗口大小已恢复默认，下次打开生效' }
  } catch (e) {
    lyricNotice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  }
}

async function testProxyMode(mode: 'direct' | 'system' | 'manual'): Promise<void> {
  if (proxyBusy.value) return
  if (mode === 'manual') {
    if (proxyUseFullUrl.value) {
      const value = proxyUrl.value.trim()
      if (!/^https?:\/\//i.test(value)) {
        proxyNotice.value = { type: 'err', text: '完整地址需以 http:// 或 https:// 开头' }
        return
      }
    } else {
      const port = proxyPort.value.trim()
      if (!/^\d{2,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
        proxyNotice.value = { type: 'err', text: '请输入有效端口（1-65535）' }
        return
      }
      proxyUrl.value = buildManualProxyUrl()
    }
  }
  proxyBusy.value = true
  proxyNotice.value = { type: 'ok', text: '正在测试连接…' }
  try {
    const r = await window.api.proxy.test(
      mode,
      mode === 'manual' ? proxyUrl.value.trim() : undefined
    )
    proxyNotice.value = { type: r.ok ? 'ok' : 'err', text: r.ok ? r.message : `连接失败：${r.message}` }
  } catch (e) {
    proxyNotice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  } finally {
    proxyBusy.value = false
  }
}

onMounted(async () => {
  settingsEl.value?.addEventListener('scroll', onSettingsScroll, { passive: true })
  await loadSettings()
  host.value = state.host
  await loadExtraSettings()
})

onBeforeUnmount(() => {
  settingsEl.value?.removeEventListener('scroll', onSettingsScroll)
  if (scrollTick) cancelAnimationFrame(scrollTick)
})

function linesToArr(text: string): string[] {
  return text
    .split(/[\n,，]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

async function saveBlacklist(): Promise<void> {
  extraNotice.value = null
  try {
    const c = await window.api.settings.save({
      blackWorks: linesToArr(blackWorksText.value),
      blackTags: linesToArr(blackTagsText.value)
    })
    blackWorksText.value = c.blackWorks.join('\n')
    blackTagsText.value = c.blackTags.join('\n')
    extraNotice.value = { type: 'ok', text: '黑名单已保存' }
  } catch (e) {
    extraNotice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  }
}

async function toggleCloseToTray(): Promise<void> {
  extraNotice.value = null
  const next = !closeToTray.value
  closeToTray.value = next
  try {
    const c = await window.api.settings.save({ closeToTray: next })
    closeToTray.value = c.closeToTray
    extraNotice.value = {
      type: 'ok',
      text: c.closeToTray
        ? '已开启：关闭窗口时最小化到系统托盘，播放不中断'
        : '已关闭：点击关闭将直接退出程序'
    }
  } catch (e) {
    closeToTray.value = !next
    extraNotice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  }
}

async function toggleGpuAcceleration(): Promise<void> {
  extraNotice.value = null
  const next = !gpuAcceleration.value
  gpuAcceleration.value = next
  try {
    const c = await window.api.settings.save({ gpuAcceleration: next })
    gpuAcceleration.value = c.gpuAcceleration
    extraNotice.value = {
      type: 'ok',
      text: c.gpuAcceleration
        ? '已开启 GPU 硬件加速，重启程序后生效'
        : '已关闭 GPU 硬件加速，重启程序后生效'
    }
  } catch (e) {
    gpuAcceleration.value = !next
    extraNotice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  }
}

async function exportBackup(): Promise<void> {
  extraNotice.value = null
  try {
    const res = await window.api.backup.export()
    extraNotice.value = { type: res.ok ? 'ok' : 'err', text: res.message }
  } catch (e) {
    extraNotice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  }
}

async function importBackup(): Promise<void> {
  extraNotice.value = null
  try {
    const res = await window.api.backup.import()
    extraNotice.value = { type: res.ok ? 'ok' : 'err', text: res.message }
  } catch (e) {
    extraNotice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  }
}

const DEFAULT_SHORTCUTS: ShortcutsConfig = {
  togglePlay: 'Ctrl+Alt+Space',
  prev: 'Ctrl+Alt+Left',
  next: 'Ctrl+Alt+Right',
  toggleLyric: 'Ctrl+Alt+L',
  toggleWindow: 'Ctrl+Alt+H'
}

async function saveShortcuts(): Promise<void> {
  if (shortcutBusy.value) return
  shortcutBusy.value = true
  shortcutNotice.value = null
  shortcutFailures.value = []
  try {
    const c = await window.api.settings.save({ shortcuts: { ...shortcuts } })
    shortcuts.togglePlay = c.shortcuts.togglePlay
    shortcuts.prev = c.shortcuts.prev
    shortcuts.next = c.shortcuts.next
    shortcuts.toggleLyric = c.shortcuts.toggleLyric
    shortcuts.toggleWindow = c.shortcuts.toggleWindow
    const res = await window.api.app.applyShortcuts()
    if (res.ok) {
      shortcutNotice.value = { type: 'ok', text: '全局快捷键已保存并生效' }
    } else {
      shortcutFailures.value = res.failed ?? []
      shortcutNotice.value = { type: 'err', text: res.message || '部分快捷键注册失败' }
    }
  } catch (e) {
    shortcutNotice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  } finally {
    shortcutBusy.value = false
  }
}

async function resetShortcuts(): Promise<void> {
  shortcuts.togglePlay = DEFAULT_SHORTCUTS.togglePlay
  shortcuts.prev = DEFAULT_SHORTCUTS.prev
  shortcuts.next = DEFAULT_SHORTCUTS.next
  shortcuts.toggleLyric = DEFAULT_SHORTCUTS.toggleLyric
  shortcuts.toggleWindow = DEFAULT_SHORTCUTS.toggleWindow
  await saveShortcuts()
}

/** 切换单/多域名模式并持久化（不影响当前登录） */
async function setHostMode(mode: 'single' | 'multi'): Promise<void> {
  if (hostMode.value === mode) return
  hostMode.value = mode
  try {
    const list = hostListText.value
      .split(/[\n,，]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    await window.api.settings.save({ hostMode: mode, apiHosts: list })
    notice.value = {
      type: 'ok',
      text: mode === 'multi' ? '已切换为多域名模式，登录时逐个验证候选地址' : '已切换为单域名模式'
    }
  } catch (e) {
    notice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  }
}

async function handleLogin(): Promise<void> {
  if (submitting.value) return
  submitting.value = true
  notice.value = null
  try {
    const hosts = hostMode.value === 'multi'
      ? hostListText.value.split(/[\n,，]+/).map((s) => s.trim()).filter(Boolean)
      : undefined
    const result = await window.api.auth.login({
      host: host.value,
      hosts,
      name: name.value.trim(),
      password: password.value
    })
    // 多域名登录成功后，把候选列表一并持久化
    if (result.ok && hosts) {
      try {
        await window.api.settings.save({ hostMode: 'multi', apiHosts: hosts })
      } catch {
        // 保存失败不影响本次登录
      }
    }
    if (result.ok) {
      notice.value = null
      statusNotice.value = { type: 'ok', text: '登录有效' }
      password.value = ''
      await refreshSession()
    } else {
      notice.value = { type: 'err', text: result.message }
    }
  } catch (e) {
    notice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  } finally {
    submitting.value = false
  }
}

async function handleCheck(): Promise<void> {
  statusNotice.value = null
  await refreshSession()
  statusNotice.value = state.loggedIn
    ? { type: 'ok', text: '登录有效' }
    : { type: 'err', text: state.message || '未登录' }
}

async function handleClearToken(): Promise<void> {
  if (!window.confirm('确定退出登录并清除本机保存的 Token 吗？清除后需要重新登录。')) return
  notice.value = null
  statusNotice.value = null
  await window.api.settings.save({ token: '' })
  await refreshSession()
  statusNotice.value = { type: 'ok', text: '已退出登录并清除本机 Token' }
}

/** Token 到期提示：剩余天数小于 7 天时标红提醒 */
const expireInfo = computed<{ text: string; warn: boolean }>(() => {
  const ts = state.expiresAt
  if (!ts) return { text: '', warn: false }
  const left = ts - Date.now()
  const days = Math.ceil(left / 86_400_000)
  if (left <= 0) return { text: 'Token 已过期', warn: true }
  const date = new Date(ts).toLocaleDateString('zh-CN')
  return {
    text: days <= 7 ? `Token 将于 ${date} 到期（剩 ${days} 天），请及时重新登录` : `Token 有效期至 ${date}`,
    warn: days <= 7
  }
})

/* ---------- 多域名节点测速 ---------- */
const hostSpeed = ref<HostSpeedResult[]>([])
const speedBusy = ref(false)
function candidateHosts(): string[] {
  const raw =
    hostMode.value === 'multi'
      ? hostListText.value.split(/[\n,，]+/)
      : [host.value]
  return Array.from(new Set(raw.map((x) => x.trim()).filter(Boolean)))
}
async function testHosts(): Promise<void> {
  const list = candidateHosts()
  if (list.length === 0) return
  speedBusy.value = true
  try {
    hostSpeed.value = await window.api.hosts.speed(list)
  } catch (e) {
    notice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  } finally {
    speedBusy.value = false
  }
}
async function switchHost(h: string): Promise<void> {
  const target = h.trim()
  if (!target || target === state.host) return
  statusNotice.value = null
  // 切换前先让播放器把当前进度落盘，保证新域名下继续听时位置不丢
  emitHostChanging()
  try {
    const res = await window.api.settings.switchHost(target)
    if (!res.ok) {
      notice.value = { type: 'err', text: res.message || '切换域名失败' }
      return
    }
    host.value = res.host
    // 不等待网络校验，立即更新当前域名并保留登录态与各页面页码
    applyHostSwitch(res.host, res.hasToken)
    statusNotice.value = {
      type: 'ok',
      text: `已切换到 ${res.host}，登录状态与页面进度已保留`
    }
    emitHostChanged()
    // 后台静默校验新域名：网络问题不退出登录，只有明确被拒绝才提示
    const switchedHost = res.host
    void (async () => {
      const result = await verifyHostKeepingLogin(switchedHost)
      if (state.host !== switchedHost) return
      if (result === 'ok') {
        statusNotice.value = { type: 'ok', text: `已切换到 ${switchedHost}，登录有效` }
      } else if (result === 'auth') {
        statusNotice.value = {
          type: 'err',
          text: `已切换到 ${switchedHost}，但登录校验未通过：${state.message || '请检查该域名'}` 
        }
      } else {
        statusNotice.value = {
          type: 'ok',
          text: `已切换到 ${switchedHost}，登录状态已保留（暂时无法连通新域名）`
        }
      }
    })()
  } catch (e) {
    notice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  }
}
</script>

<template>
  <div ref="settingsEl" class="settings">
    <div class="settings-layout">
      <nav class="settings-nav" aria-label="设置快捷跳转">
        <div class="nav-title">快速跳转</div>
        <button
          v-for="item in navItems"
          :key="item.id"
          type="button"
          class="nav-item"
          :class="{ active: activeNav === item.id }"
          @click="jumpTo(item.id)"
        >
          {{ item.label }}
        </button>
      </nav>

      <div class="content">
        <div class="page-head">
          <h1>设置</h1>
          <p>账号、窗口与托盘、全局快捷键和黑名单。地址与 Token 只保存在本机，不会上传。</p>
        </div>

        <div v-if="extraNotice" class="notice extra-notice" :class="extraNotice.type">
          {{ extraNotice.text }}
        </div>

        <!-- 账号状态 -->
        <section id="sec-status" class="card status-card">
          <div class="status-row">
            <span class="status-dot" :class="{ on: state.loggedIn }"></span>
            <div class="status-txt">
              <div class="st-title">
                <span>{{ state.loggedIn ? '已登录' : '未登录' }}</span>
                <span v-if="statusNotice" class="status-badge" :class="statusNotice.type">
                  <span class="notice-ico" v-html="ICONS[statusNotice.type === 'ok' ? 'check' : 'alert']"></span>
                  {{ statusNotice.text }}
                </span>
              </div>
              <div class="st-sub">
                {{ state.host || '尚未配置服务器地址' }}
                <template v-if="state.loggedIn && state.user?.name">
                  · 账号 {{ state.nonPrivate ? '已隐藏' : state.user.name }}
                </template>
                <template v-if="state.loggedIn && state.user?.email">
                  · {{ state.nonPrivate ? '邮箱已隐藏' : state.user.email }}
                </template>
              </div>
              <div v-if="state.loggedIn && expireInfo.text" class="st-expire" :class="{ warn: expireInfo.warn }">
                {{ expireInfo.text }}
              </div>
            </div>
            <div class="status-actions">
              <button type="button" class="btn-ghost" @click="handleCheck">校验当前登录</button>
              <button type="button" class="btn-danger" @click="handleClearToken">退出登录</button>
            </div>
          </div>
        </section>

        <!-- 登录表单 -->
        <section id="sec-account" class="card">
          <div class="card-title">服务器与账号</div>

          <div class="host-mode-row">
            <span class="lbl">域名模式</span>
            <div class="host-mode-btns">
              <button
                type="button"
                class="mode-btn"
                :class="{ on: hostMode === 'single' }"
                @click="setHostMode('single')"
              >单域名</button>
              <button
                type="button"
                class="mode-btn"
                :class="{ on: hostMode === 'multi' }"
                @click="setHostMode('multi')"
              >多域名</button>
            </div>
            <span class="hint">多域名模式下登录会逐个验证候选地址，自动使用可用的那个</span>
          </div>

          <div class="form">
            <label v-if="hostMode === 'single'" class="field">
              <span class="lbl">服务器 API 地址</span>
              <input
                v-model="host"
                class="input"
                type="url"
                placeholder="https://api.asmr-300.com"
                spellcheck="false"
                autocomplete="off"
              />
            </label>
            <label v-else class="field">
              <span class="lbl">服务器 API 地址（每行一个，登录时逐个验证）</span>
              <textarea
                v-model="hostListText"
                class="input textarea"
                rows="4"
                spellcheck="false"
                placeholder="https://api.asmr-300.com&#10;https://api.asmr.one"
              ></textarea>
            </label>
            <div class="host-speed">
              <button type="button" class="btn-ghost" :disabled="speedBusy" @click="testHosts">
                {{ speedBusy ? '测速中…' : '测速并选择节点' }}
              </button>
              <span class="hint">按响应延迟排序，点「切换」立刻生效，保留登录与页面进度</span>
            </div>
            <div v-if="hostSpeed.length" class="speed-list">
              <div
                v-for="item in hostSpeed"
                :key="item.host"
                class="speed-item"
                :class="{ current: item.host === state.host, bad: !item.ok }"
              >
                <span class="speed-dot"></span>
                <span class="speed-host">{{ item.host }}</span>
                <span class="speed-ms">{{ item.ok ? `${item.ms} ms` : item.message }}</span>
                <button
                  type="button"
                  class="speed-use"
                  :disabled="item.host === state.host"
                  @click="switchHost(item.host)"
                >
                  {{ item.host === state.host ? '当前' : '切换' }}
                </button>
              </div>
            </div>

            <div class="row2">
              <label class="field">
                <span class="lbl">用户名 / 邮箱</span>
                <input
                  v-model="name"
                  class="input"
                  type="text"
                  placeholder="name 或 email"
                  spellcheck="false"
                  autocomplete="off"
                />
              </label>
              <label class="field">
                <span class="lbl">密码</span>
                <input
                  v-model="password"
                  class="input"
                  type="password"
                  placeholder="password"
                  autocomplete="off"
                  @keyup.enter="handleLogin"
                />
              </label>
            </div>

            <div class="actions">
              <button type="button" class="btn-primary" :disabled="submitting" @click="handleLogin">
                {{ submitting ? '登录中…' : '登录并获取 Token' }}
              </button>
              <span class="hint">请求会自动跟随系统代理（需先在代理软件中开启）</span>
            </div>
          </div>

          <div v-if="notice" class="notice" :class="notice.type">
            <span class="notice-ico" v-html="ICONS[notice.type === 'ok' ? 'check' : 'alert']"></span>
            {{ notice.text }}
          </div>
          <NetworkErrorHint v-if="notice?.type === 'err' && isNetworkError(notice.text)" class="login-net-hint" />
        </section>

        <!-- 网络代理 -->
        <section id="sec-proxy" class="card">
          <div class="card-title">网络代理</div>
          <p class="desc">
            原网站服务端在部分网络环境下需要代理才能访问，这是网站的要求，并非软件本身需要。默认「自动」会先直连，失败后再走系统代理。
            播放音频时会单独探测音频源线路：先尝试直连，直连不通自动改用当前代理；下方测试按钮只检测服务端 API 是否连通。
          </p>
          <div class="proxy-modes">
            <button
              v-for="m in [
                { key: 'auto', label: '自动（直连→系统代理）' },
                { key: 'direct', label: '始终直连' },
                { key: 'system', label: '系统代理（自动获取）' },
                { key: 'manual', label: '手动指定' }
              ]"
              :key="m.key"
              type="button"
              class="proxy-mode"
              :class="{ active: proxyMode === m.key }"
              @click="proxyMode = m.key as typeof proxyMode"
            >
              <span class="radio-dot"></span>{{ m.label }}
            </button>
          </div>
          <div v-if="proxyMode === 'manual'" class="cfg-row">
            <span class="k">{{ proxyUseFullUrl ? '完整地址' : '代理端口' }}</span>
            <div v-if="!proxyUseFullUrl" class="proxy-port-wrap">
              <span class="proxy-prefix">http://127.0.0.1:</span>
              <input
                v-model="proxyPort"
                class="input proxy-port-input"
                type="text"
                inputmode="numeric"
                maxlength="5"
                placeholder="7890"
                spellcheck="false"
              />
            </div>
            <input
              v-else
              v-model="proxyUrl"
              class="input"
              type="text"
              placeholder="http://127.0.0.1:7890 或 socks5://host:port"
              spellcheck="false"
            />
            <button type="button" class="proxy-toggle" @click="toggleProxyInputMode">
              {{ proxyUseFullUrl ? '固定为本机' : '取消固定' }}
            </button>
          </div>
          <div class="actions">
            <button type="button" class="btn-primary" :disabled="proxyBusy" @click="saveProxy">
              {{ proxyBusy ? '处理中…' : '保存代理设置' }}
            </button>
            <button type="button" class="btn-ghost" :disabled="proxyBusy" @click="testProxyMode('direct')">
              测试直连
            </button>
            <button type="button" class="btn-ghost" :disabled="proxyBusy" @click="testProxyMode('system')">
              测试系统代理
            </button>
            <button
              v-if="proxyMode === 'manual'"
              type="button"
              class="btn-ghost"
              :disabled="proxyBusy"
              @click="testProxyMode('manual')"
            >
              测试手动代理
            </button>
          </div>
          <div v-if="proxyNotice" class="notice" :class="proxyNotice.type">{{ proxyNotice.text }}</div>
        </section>

        <!-- 歌词设置 -->
        <section id="sec-lyric" class="card">
          <div class="card-title">歌词设置</div>
          <p class="desc">
            自定义歌词颜色与字号，应用内歌词与桌面歌词同步生效；字号严格固定，不随句子长短或窗口大小变化，长句自动折行。窗口可拖右下角调整大小。
          </p>
          <div class="switch-row">
            <div class="switch-txt">
              <div class="sw-title">点击播放时自动显示桌面歌词</div>
              <div class="sw-sub">
                开启后，每次开始播放都会自动弹出桌面歌词；关闭后需通过全局快捷键或托盘菜单手动打开。播放中手动关闭歌词窗口，会在下次开始播放时再自动弹出。
              </div>
            </div>
            <button
              type="button"
              class="switch"
              :class="{ on: lyricAutoShow }"
              role="switch"
              :aria-checked="lyricAutoShow"
              :title="lyricAutoShow ? '当前：播放时自动显示桌面歌词' : '当前：桌面歌词需手动打开'"
              @click="toggleLyricAutoShow"
            >
              <span class="knob"></span>
            </button>
          </div>
          <div class="lyric-colors">
            <label class="lyric-color-item">
              <input v-model="lyricColor" type="color" class="color-input" @change="saveLyricStyle" />
              <span>当前行</span>
              <code>{{ lyricColor }}</code>
            </label>
            <label class="lyric-color-item">
              <input v-model="lyricNextColor" type="color" class="color-input" @change="saveLyricStyle" />
              <span>下一行</span>
              <code>{{ lyricNextColor }}</code>
            </label>
          </div>
          <div class="lyric-presets">
            <button
              v-for="p in lyricPresets"
              :key="p.label"
              type="button"
              class="lyric-preset"
              :title="p.label"
              @click="applyLyricPreset(p)"
            >
              <span class="preset-dot" :style="{ background: p.color }"></span>
              {{ p.label }}
            </button>
          </div>
          <div class="lyric-sliders">
            <div class="lyric-opacity">
              <span class="lbl">背景透明度</span>
              <input
                v-model.number="lyricBgOpacity"
                type="range"
                min="0"
                max="100"
                step="1"
                class="opacity-range"
                @change="saveLyricStyle"
              />
              <span class="opacity-val">{{ lyricBgOpacity }}%</span>
              <span class="hint">0 全透明，100 完全不透明</span>
            </div>
            <div class="lyric-opacity">
              <span class="lbl">歌词字号</span>
              <input
                v-model.number="lyricFontSize"
                type="range"
                min="12"
                max="48"
                step="1"
                class="opacity-range"
                @change="saveLyricStyle"
              />
              <span class="opacity-val">{{ lyricFontSize }}px</span>
              <span class="hint">严格按此字号显示，不随句子长短或窗口大小变化</span>
            </div>
          </div>
          <div class="actions">
            <button type="button" class="btn-ghost" @click="resetLyricWindowSize">恢复歌词窗口默认大小</button>
          </div>
          <div v-if="lyricNotice" class="notice" :class="lyricNotice.type">{{ lyricNotice.text }}</div>
        </section>

      <!-- 窗口与托盘 -->
      <section id="sec-window" class="card">
        <div class="card-title">窗口与托盘</div>
        <div class="switch-row">
          <div class="switch-txt">
            <div class="sw-title">关闭主窗口时最小化到系统托盘</div>
            <div class="sw-sub">
              开启后点窗口右上角关闭按钮只会隐藏窗口，音乐继续播放；从托盘图标右键可播放 / 切歌 / 切换桌面歌词，或选择「退出 HappiEar」真正退出。
            </div>
          </div>
          <button
            type="button"
            class="switch"
            :class="{ on: closeToTray }"
            role="switch"
            :aria-checked="closeToTray"
            :title="closeToTray ? '当前：关闭窗口最小化到托盘' : '当前：关闭窗口直接退出'"
            @click="toggleCloseToTray"
          >
            <span class="knob"></span>
          </button>
        </div>
      </section>

      <!-- 性能 -->
      <section id="sec-perf" class="card">
        <div class="card-title">性能</div>
        <div class="switch-row">
          <div class="switch-txt">
            <div class="sw-title">启用 GPU 硬件加速</div>
            <div class="sw-sub">
              开启后滑动和动画更流畅；若显卡驱动异常导致闪退，可关闭并重启，重启后生效。
            </div>
          </div>
          <button
            type="button"
            class="switch"
            :class="{ on: gpuAcceleration }"
            role="switch"
            :aria-checked="gpuAcceleration"
            :title="gpuAcceleration ? '当前：已启用（重启后生效）' : '当前：已关闭（重启后生效）'"
            @click="toggleGpuAcceleration"
          >
            <span class="knob"></span>
          </button>
        </div>
      </section>

      <!-- 全局快捷键 -->
      <section id="sec-shortcuts" class="card">
        <div class="card-title">全局快捷键</div>
        <div class="form">
          <div v-for="f in shortcutFields" :key="f.key" class="shortcut-row">
            <span class="sc-label">{{ f.label }}</span>
            <button
              type="button"
              class="sc-input"
              :class="{ recording: recordingKey === f.key }"
              tabindex="0"
              @click="startRecording(f.key)"
              @keydown="onRecordKeydown($event, f.key)"
            >
              <template v-if="recordingKey === f.key">
                <span class="rec-dot"></span> 请按下快捷键…（Esc 取消 / Backspace 清空）
              </template>
              <template v-else-if="shortcuts[f.key]">
                {{ formatShortcut(shortcuts[f.key]) }}
              </template>
              <template v-else>
                <span class="sc-placeholder">点击录入快捷键</span>
              </template>
            </button>
          </div>
        </div>
        <div class="actions">
          <button type="button" class="btn-primary" :disabled="shortcutBusy" @click="saveShortcuts">
            {{ shortcutBusy ? '应用中…' : '保存并应用快捷键' }}
          </button>
          <button type="button" class="btn-ghost" :disabled="shortcutBusy" @click="resetShortcuts">
            恢复默认
          </button>
        </div>
        <div class="hint sc-hint">
          点击右侧输入框后直接按下组合键即可录入，无需手打。录制中按 Esc 取消、按 Backspace 清空。
          若被其他程序占用会提示具体冲突项。
        </div>
        <div v-if="shortcutNotice" class="notice" :class="shortcutNotice.type">
          <span class="notice-ico" v-html="ICONS[shortcutNotice.type === 'ok' ? 'check' : 'alert']"></span>
          <span>{{ shortcutNotice.text }}</span>
        </div>
        <div v-if="shortcutFailures.length > 0" class="fail-list">
          <div v-for="f in shortcutFailures" :key="f.action" class="fail-item">
            <span class="fail-label">{{ f.label }}</span>
            <code>{{ formatShortcut(f.accelerator) }}</code>
            <span class="fail-st">注册失败</span>
          </div>
        </div>
      </section>

      <!-- 黑名单 -->
      <section id="sec-blacklist" class="card">
        <div class="card-title">黑名单</div>
        <div class="form">
          <div class="row2">
            <label class="field">
              <span class="lbl">作品黑名单（每行一个 RJ 号 / 作品 ID）</span>
              <textarea
                v-model="blackWorksText"
                class="input textarea"
                rows="3"
                placeholder="RJ01683351"
                spellcheck="false"
              ></textarea>
            </label>
            <label class="field">
              <span class="lbl">标签黑名单（每行一个标签）</span>
              <textarea
                v-model="blackTagsText"
                class="input textarea"
                rows="3"
                placeholder="标签名"
                spellcheck="false"
              ></textarea>
            </label>
          </div>
        </div>
        <div class="actions">
          <button type="button" class="btn-primary" @click="saveBlacklist">保存黑名单</button>
          <span class="hint">命中黑名单的作品会在全部 / 搜索 / 收藏 / 播放列表结果中被过滤</span>
        </div>
      </section>

      <!-- 备份 -->
      <section id="sec-backup" class="card">
        <div class="card-title">备份与恢复</div>
        <p class="desc">
          导出配置、界面状态、播放历史、收藏评分与备注为 JSON 文件；播放列表本身保存在网站，备份中只记录快照。
        </p>
        <div class="actions">
          <button type="button" class="btn-primary" @click="exportBackup">导出备份</button>
          <button type="button" class="btn-ghost" @click="importBackup">导入备份</button>
          <span class="hint">备份文件包含登录 Token，请妥善保管</span>
        </div>
      </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.settings {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px 24px 40px;
}
.settings-layout {
  display: flex;
  align-items: flex-start;
  gap: 20px;
  max-width: 920px;
  margin: 0 auto;
}
.settings-nav {
  flex: 0 0 132px;
  position: sticky;
  top: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px 0;
}
.nav-title {
  font-size: 11px;
  color: var(--text-3);
  letter-spacing: 0.4px;
  padding: 0 10px 8px;
}
.nav-item {
  height: 32px;
  padding: 0 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-3);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s, color 0.15s;
}
.nav-item:hover {
  background: rgba(255, 255, 255, 0.05);
  color: var(--text-2);
}
.nav-item.active {
  background: rgba(138, 180, 255, 0.14);
  color: var(--accent-strong);
  font-weight: 600;
}
.content {
  flex: 1;
  min-width: 0;
  max-width: 720px;
}
.page-head h1 {
  margin: 0;
  font-size: 22px;
  font-weight: 650;
  letter-spacing: 0.3px;
}
.page-head p {
  margin: 7px 0 0;
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.7;
}
.card {
  margin-top: 16px;
  padding: 18px 20px;
  border-radius: var(--radius-lg);
  border: 1px solid var(--stroke);
  background: rgba(18, 22, 32, 0.72);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.18);
  scroll-margin-top: 12px;
}
.card-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text);
  margin-bottom: 14px;
}
.card-title::before {
  content: '';
  width: 3px;
  height: 14px;
  border-radius: 2px;
  background: var(--accent);
  flex: 0 0 3px;
}
.desc {
  margin: -2px 0 14px;
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--text-3);
}
.status-card {
  margin-top: 18px;
}
.status-row {
  display: flex;
  align-items: center;
  gap: 12px;
}
.status-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--text-3);
  flex: 0 0 9px;
}
.status-dot.on {
  background: var(--ok);
  box-shadow: 0 0 10px rgba(110, 231, 183, 0.65);
}
.status-txt {
  min-width: 0;
  flex: 1;
}
.st-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 13px;
  font-weight: 600;
  color: var(--text);
}
.status-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
}
.status-badge.ok {
  color: var(--ok);
  background: rgba(110, 231, 183, 0.09);
  border: 1px solid rgba(110, 231, 183, 0.24);
}
.status-badge.err {
  color: #ff9ea2;
  background: rgba(255, 120, 130, 0.08);
  border: 1px solid rgba(255, 120, 130, 0.24);
}
.st-sub {
  margin-top: 3px;
  font-size: 11.5px;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.status-actions {
  display: flex;
  gap: 8px;
  flex: 0 0 auto;
}
.host-mode-row {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 14px;
}
.host-mode-btns {
  display: flex;
  gap: 8px;
}
.mode-btn {
  min-width: 84px;
  height: 32px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: transparent;
  color: var(--text-2);
  font-size: 12px;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.mode-btn:hover {
  border-color: rgba(138, 180, 255, 0.4);
}
.mode-btn.on {
  border-color: rgba(138, 180, 255, 0.55);
  background: rgba(138, 180, 255, 0.16);
  color: var(--text);
  font-weight: 600;
}
.form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.field {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.lbl {
  margin-bottom: 7px;
  font-size: 12px;
  color: var(--text-2);
}
.input {
  height: 38px;
  width: 100%;
  padding: 0 12px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text);
  font-size: 13px;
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
.row2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
.proxy-toggle {
  flex: 0 0 auto;
  height: 34px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text-2);
  font-size: 11px;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.15s, border-color 0.15s;
}
.proxy-toggle:hover {
  color: var(--accent-strong);
  border-color: rgba(138, 180, 255, 0.45);
}
.lyric-colors {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 4px;
}
.lyric-color-item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 12px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
  font-size: 12px;
  color: var(--text-2);
  cursor: pointer;
}
.lyric-color-item code {
  margin-left: auto;
  font-size: 11px;
  color: var(--text-3);
}
.color-input {
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: transparent;
  cursor: pointer;
}
.lyric-presets {
  display: flex;
  gap: 7px;
  flex-wrap: wrap;
  margin-top: 10px;
}
.lyric-preset {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-2);
  font-size: 11.5px;
  cursor: pointer;
  transition: all 0.15s;
}
.lyric-preset:hover {
  color: var(--text);
  border-color: rgba(138, 180, 255, 0.4);
}
.preset-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  box-shadow: 0 0 8px currentColor;
}
.lyric-sliders {
  margin-top: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.lyric-opacity {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr) 46px;
  align-items: center;
  gap: 10px;
}
.lyric-opacity .lbl {
  margin: 0;
  font-size: 12px;
  color: var(--text-2);
}
.opacity-range {
  width: 100%;
  accent-color: var(--accent);
  cursor: pointer;
}
.opacity-val {
  text-align: right;
  font-size: 11.5px;
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}
.lyric-opacity .hint {
  grid-column: 2 / 4;
  margin-top: -6px;
  font-size: 10.5px;
  color: var(--text-3);
}
.proxy-port-wrap {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
}
.proxy-prefix {
  height: 38px;
  display: inline-flex;
  align-items: center;
  padding: 0 10px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-right: 0;
  border-radius: 10px 0 0 10px;
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-3);
  font-family: ui-monospace, Consolas, monospace;
  font-size: 12px;
  white-space: nowrap;
}
.proxy-port-input {
  border-radius: 0 10px 10px 0 !important;
  flex: 1;
  min-width: 0;
}
.cfg-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
}
.cfg-row > .k {
  flex: 0 0 76px;
  font-size: 12px;
  color: var(--text-2);
}
.proxy-modes {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-bottom: 14px;
}
.proxy-mode {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 12px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-2);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  transition: all 0.15s;
}
.radio-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.28);
  flex: 0 0 12px;
  position: relative;
}
.proxy-mode:hover {
  border-color: rgba(138, 180, 255, 0.4);
  color: var(--text);
}
.proxy-mode.active {
  border-color: rgba(138, 180, 255, 0.6);
  background: rgba(138, 180, 255, 0.14);
  color: var(--accent-strong);
}
.proxy-mode.active .radio-dot {
  border-color: var(--accent);
}
.proxy-mode.active .radio-dot::after {
  content: '';
  position: absolute;
  inset: 2px;
  border-radius: 50%;
  background: var(--accent);
}
.actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 4px;
  flex-wrap: wrap;
}
.btn-primary {
  height: 34px;
  padding: 0 16px;
  border: 0;
  border-radius: 9px;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s, transform 0.15s;
}
.btn-primary:hover:not(:disabled) {
  background: var(--accent-strong);
}
.btn-primary:active:not(:disabled) {
  transform: scale(0.98);
}
.btn-primary:disabled {
  opacity: 0.55;
  cursor: default;
}
.btn-ghost,
.btn-danger {
  height: 34px;
  padding: 0 12px;
  border-radius: 9px;
  font-size: 12px;
  cursor: pointer;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: var(--text-2);
  transition: all 0.15s;
  white-space: nowrap;
}
.btn-ghost:hover {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.2);
}
.btn-danger:hover {
  color: #ff9ea2;
  border-color: rgba(229, 72, 77, 0.45);
  background: rgba(229, 72, 77, 0.08);
}
.hint {
  font-size: 11px;
  color: var(--text-3);
}
.notice {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 16px;
  padding: 9px 12px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  line-height: 1.5;
}
.notice.ok {
  border: 1px solid rgba(110, 231, 183, 0.22);
  background: rgba(110, 231, 183, 0.07);
  color: var(--ok);
}
.notice.err {
  border: 1px solid rgba(255, 120, 130, 0.22);
  background: rgba(255, 120, 130, 0.07);
  color: #ff9ea2;
}
.notice-ico {
  display: inline-flex;
  flex: 0 0 auto;
}
.extra-notice {
  margin-top: 14px;
}
.login-net-hint {
  margin-top: 10px;
}
.input.textarea {
  height: auto;
  min-height: 70px;
  padding: 9px 12px;
  line-height: 1.6;
  resize: vertical;
  font-family: inherit;
}
.switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
}
.switch-txt {
  min-width: 0;
}
.sw-title {
  font-size: 13px;
  color: var(--text);
}
.sw-sub {
  margin-top: 5px;
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--text-3);
}
.switch {
  flex: 0 0 auto;
  width: 42px;
  height: 24px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.06);
  padding: 0;
  cursor: pointer;
  position: relative;
  transition: background 0.18s, border-color 0.18s;
}
.switch .knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--text-2);
  transition: transform 0.18s, background 0.18s;
}
.switch.on {
  background: rgba(138, 180, 255, 0.35);
  border-color: rgba(138, 180, 255, 0.65);
}
.switch.on .knob {
  transform: translateX(18px);
  background: #fff;
}
.shortcut-row {
  display: flex;
  align-items: center;
  gap: 12px;
}
.sc-label {
  flex: 0 0 132px;
  font-size: 12.5px;
  color: var(--text-2);
}
.sc-input {
  flex: 1;
  min-width: 0;
  height: 40px;
  padding: 0 14px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text);
  font-family: ui-monospace, Consolas, "Microsoft YaHei UI", monospace;
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 8px;
  transition: border-color 0.15s, background 0.15s;
}
.sc-input:hover {
  border-color: rgba(138, 180, 255, 0.4);
  background: rgba(138, 180, 255, 0.06);
}
.sc-input.recording {
  border-color: rgba(138, 180, 255, 0.7);
  background: rgba(138, 180, 255, 0.12);
  color: var(--accent-strong);
}
.sc-placeholder {
  color: var(--text-3);
  font-family: inherit;
}
.rec-dot {
  width: 7px;
  height: 7px;
  flex: 0 0 7px;
  border-radius: 50%;
  background: var(--accent);
  animation: rec-pulse 1s ease-in-out infinite;
}
@keyframes rec-pulse {
  50% {
    opacity: 0.35;
  }
}
.sc-hint {
  margin-top: 10px;
  line-height: 1.8;
}
.sc-hint code {
  font-family: ui-monospace, Consolas, monospace;
  font-size: 11px;
  color: var(--text-2);
  padding: 1px 5px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.05);
}
.fail-list {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.fail-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
  color: var(--text-2);
}
.fail-item code {
  font-family: ui-monospace, Consolas, monospace;
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 5px;
  background: rgba(255, 120, 130, 0.12);
  color: #ff9ea2;
}
.fail-st {
  color: #ff9ea2;
}

.st-expire {
  margin-top: 4px;
  font-size: 11px;
  color: var(--text-3);
}
.st-expire.warn {
  color: #ff9ea2;
}
.host-speed {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 4px;
}
.speed-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
}
.speed-item {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 10px;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.07);
  background: rgba(255, 255, 255, 0.03);
  font-size: 11.5px;
  color: var(--text-2);
}
.speed-item.current {
  border-color: rgba(138, 180, 255, 0.4);
  background: rgba(138, 180, 255, 0.1);
}
.speed-item.bad {
  border-color: rgba(255, 120, 130, 0.3);
}
.speed-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #6ee7b7;
  flex: 0 0 auto;
}
.speed-item.bad .speed-dot {
  background: #ff8a8f;
}
.speed-host {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.speed-ms {
  font-size: 10.5px;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.speed-use {
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid rgba(138, 180, 255, 0.35);
  background: transparent;
  color: var(--accent-strong);
  font-size: 10.5px;
  cursor: pointer;
}
.speed-use:disabled {
  opacity: 0.5;
  cursor: default;
  border-color: rgba(255, 255, 255, 0.12);
  color: var(--text-3);
}
</style>
