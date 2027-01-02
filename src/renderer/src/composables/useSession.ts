import { reactive } from 'vue'
import type { UserInfo } from '../../../shared/types'

const state = reactive({
  host: '',
  hasToken: false,
  loggedIn: false,
  checking: false,
  user: null as UserInfo | null,
  expiresAt: null as number | null,
  message: '',
  nonPrivate: false
})

async function loadSettings(): Promise<void> {
  const cfg = await window.api.settings.get()
  state.host = cfg.host
  state.hasToken = !!cfg.token
  state.nonPrivate = !!cfg.nonPrivate
}

async function refreshSession(): Promise<void> {
  state.checking = true
  try {
    await loadSettings()
    const result = await window.api.auth.check()
    state.loggedIn = result.loggedIn
    state.user = result.user ?? null
    state.expiresAt = result.expiresAt ?? null
    state.message = result.message
  } catch (e) {
    state.loggedIn = false
    state.message = e instanceof Error ? e.message : String(e)
  } finally {
    state.checking = false
  }
}

async function toggleNonPrivate(value: boolean): Promise<void> {
  state.nonPrivate = value
  try {
    const cfg = await window.api.settings.save({ nonPrivate: value })
    state.nonPrivate = !!cfg.nonPrivate
  } catch {
    // 保存失败时保持内存状态，下次操作会重试
  }
}

/** 切换域名后立即更新界面上的当前域名，保持原有登录状态，不等网络校验 */
function applyHostSwitch(host: string, hasToken: boolean): void {
  state.host = host
  state.hasToken = hasToken
}

/**
 * 后台校验切换后的域名：
 * - 校验成功：保持已登录；
 * - 明确被新域名拒绝（401 / Token 失效）：标记未登录并给出提示；
 * - 网络/代理暂时不通：不清掉登录态，避免误以为要重新登录。
 */
async function verifyHostKeepingLogin(
  expectedHost: string
): Promise<'ok' | 'auth' | 'network'> {
  try {
    const result = await window.api.auth.verifyHost()
    if (state.host !== expectedHost) return 'ok'
    if (result.loggedIn) {
      state.loggedIn = true
      if (result.user) state.user = result.user
      if (result.expiresAt !== undefined) state.expiresAt = result.expiresAt
      state.message = result.message || ''
      return 'ok'
    }
    if (
      result.ok ||
      result.code === 'AUTH_EXPIRED' ||
      /登录已过期|登录已失效|Token|未登录/i.test(result.message || '')
    ) {
      state.loggedIn = false
      state.message = result.message || ''
      return 'auth'
    }
    return 'network'
  } catch {
    return 'network'
  }
}

export function useSession() {
  return {
    state,
    loadSettings,
    refreshSession,
    applyHostSwitch,
    verifyHostKeepingLogin,
    toggleNonPrivate
  }
}
