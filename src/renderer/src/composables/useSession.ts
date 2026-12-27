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

export function useSession() {
  return { state, loadSettings, refreshSession, toggleNonPrivate }
}
