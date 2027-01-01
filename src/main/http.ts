import { app, session } from 'electron'
import type { Session } from 'electron'
import { readConfig, saveConfig } from './config'

/**
 * 统一网络请求层。
 *
 * 背景：目标站点过去可直连，现在部分网络环境需要代理（VPN）。
 * 直接用 net.fetch 会始终走系统代理，无法“先直连再回退”。
 * 这里用三个独立 session 分别配置 直连 / 系统代理 / 手动代理，
 * 请求时按配置选择，互不干扰并发。
 */

const DIRECT_PARTITION = 'persist:happiear-direct'
const SYSTEM_PARTITION = 'persist:happiear-system'
const MANUAL_PARTITION = 'persist:happiear-manual'
// electron-updater 内部使用独立会话（net.request），必须与应用的代理策略同步
const UPDATER_PARTITION = 'electron-updater'

let ready = false
let configuredProxy = ''

function getSession(partition: string): Session {
  return session.fromPartition(partition)
}

/** 应用启动后调用一次，配置三个会话的代理模式 */
export async function setupHttpSessions(): Promise<void> {
  if (!app.isReady()) return
  const direct = getSession(DIRECT_PARTITION)
  const system = getSession(SYSTEM_PARTITION)
  await Promise.all([
    direct.setProxy({ mode: 'direct' }),
    system.setProxy({ mode: 'system' })
  ])
  ready = true
  await applyManualProxy()
  // 媒体元素走默认会话，必须与 API 统一代理链路
  await applyDefaultSessionProxy()
}

/** 把手动代理地址规范化成 Electron 的 proxyRules 字符串 */
function proxyRulesFromUrl(url: string): string {
  const raw = url.trim()
  // 已经是 Electron proxyRules 形式则原样保留，避免重复拼前缀
  if (/^(socks5|socks4|http|https)=/i.test(raw)) return raw
  const m = /^([a-z0-9]+):\/\/([^/\s]+)/i.exec(raw)
  if (m) {
    const scheme = m[1].toLowerCase()
    const host = m[2]
    if (scheme === 'socks5' || scheme === 'socks4') return `${scheme}=${host}`
    // http:// 或 https:// 代理地址都要同时接管 HTTP 与 HTTPS 请求
    return `http=${host};https=${host}`
  }
  // 纯 host:port
  return `http=${raw};https=${raw}`
}

/** 当手动代理地址变更时调用；地址为空则手动会话也走直连 */
export async function applyManualProxy(): Promise<void> {
  if (!ready) return
  const cfg = readConfig()
  const url = cfg.proxyUrl.trim()
  if (url === configuredProxy) return
  configuredProxy = url
  const manual = getSession(MANUAL_PARTITION)
  if (!url) {
    await manual.setProxy({ mode: 'direct' })
    return
  }
  await manual.setProxy({
    mode: 'fixed_servers',
    proxyRules: proxyRulesFromUrl(url),
    proxyBypassRules: 'localhost,127.0.0.1,::1'
  })
}

async function applyProxyToSession(target: Session, mode: string, url: string): Promise<void> {
  if (mode === 'manual') {
    if (url) {
      await target.setProxy({
        mode: 'fixed_servers',
        proxyRules: proxyRulesFromUrl(url),
        proxyBypassRules: 'localhost,127.0.0.1,::1'
      })
      return
    }
    await target.setProxy({ mode: 'direct' })
    return
  }
  if (mode === 'direct') {
    await target.setProxy({ mode: 'direct' })
    return
  }
  // system 与 auto 都走系统代理
  await target.setProxy({ mode: 'system' })
}

/**
 * 让渲染进程的 <video>/<audio> 媒体请求、以及 electron-updater 的更新下载都遵循代理。
 *
 * apiFetch 用的是三个专用 partition，而媒体元素的 src 走 defaultSession，
 * electron-updater 又用自己的 'electron-updater' 会话（net.request），三者互相独立。
 * 若不在这里统一同步，就会出现「API 能拿到流地址，但音频或更新包一直卡在加载中」。
 * auto 模式无法在媒体元素上做请求级回退，统一用 system：系统未设代理时等价直连，
 * 系统设了代理时正好走代理。
 */
export async function applyDefaultSessionProxy(): Promise<void> {
  if (!app.isReady()) return
  const cfg = readConfig()
  const mode = cfg.proxyMode ?? 'auto'
  const url = cfg.proxyUrl.trim()
  await applyProxyToSession(session.defaultSession, mode, url)
  await applyProxyToSession(session.fromPartition(UPDATER_PARTITION, { cache: false }), mode, url)
}

/**
 * 更新源访问路线：
 * direct = 先直连（本地网络，不走代理）
 * proxy = 走配置的代理（手动代理优先，否则系统代理）
 */
export type UpdaterRoute = 'direct' | 'proxy'

/** 让 electron-updater 会话按指定路线访问更新源 */
export async function applyUpdaterRoute(route: UpdaterRoute): Promise<void> {
  if (!app.isReady()) return
  const updaterSession = session.fromPartition(UPDATER_PARTITION, { cache: false })
  const cfg = readConfig()
  if (route === 'direct') {
    await updaterSession.setProxy({ mode: 'direct' })
    return
  }
  const manual = cfg.proxyMode === 'manual' && cfg.proxyUrl.trim() !== ''
  await applyProxyToSession(updaterSession, manual ? 'manual' : 'system', cfg.proxyUrl.trim())
}

/**
 * 探测更新源能否直连：先直连请求 latest.yml，超时或网络失败则改走代理。
 * 直连成功返回 direct，否则返回 proxy（真正失败时由后续检查/下载的重试兜底）。
 */
export async function probeUpdaterRoute(feedUrl: string): Promise<UpdaterRoute> {
  let target = feedUrl
  try {
    const base = feedUrl.endsWith('/') ? feedUrl : `${feedUrl}/`
    target = new URL('latest.yml', base).href
  } catch {
    // 地址非法时交给后续校验
  }
  try {
    const res = await getSession(DIRECT_PARTITION).fetch(target, {
      method: 'GET',
      headers: { Accept: '*/*' },
      signal: AbortSignal.timeout(4000)
    } as RequestInit & { bypassCustomProtocolHandlers?: boolean })
    if (res.status < 500) return 'direct'
  } catch {
    // 直连失败，改走代理
  }
  return 'proxy'
}

/**
 * 重建 electron-updater 会话的网络状态：关闭长时间运行残留的挂起连接、清缓存并按路线重设代理。
 * 程序长时间开着时，更新器的长连接可能已经僵死，仅重设代理无法恢复；
 * 重建会话等价于「重开软件」对下载链路的效果，无需重启整个应用。
 */
export async function refreshUpdaterProxy(route: UpdaterRoute = 'proxy'): Promise<void> {
  if (!app.isReady()) return
  const updaterSession = session.fromPartition(UPDATER_PARTITION, { cache: false })
  try {
    await updaterSession.closeAllConnections()
    await updaterSession.clearCache()
  } catch {
    // 忽略清理失败，继续重设代理
  }
  await applyUpdaterRoute(route)
}

function chooseSession(mode: 'direct' | 'system' | 'manual'): Session {
  if (mode === 'system') return getSession(SYSTEM_PARTITION)
  if (mode === 'manual') return getSession(MANUAL_PARTITION)
  return getSession(DIRECT_PARTITION)
}

/** 判断是否为“网络层”错误（可回退到代理） */
function isNetworkError(e: unknown): boolean {
  if (!(e instanceof Error)) return false
  const raw = e.message || e.name
  return (
    e.name === 'TimeoutError' ||
    e.name === 'AbortError' ||
    /timeout|ERR_|网络|连接|代理|fetch failed/i.test(raw)
  )
}

/**
 * 统一 fetch 入口，替代全局 net.fetch。
 * 按配置的代理策略选择会话；auto 模式先直连，网络错误时回退系统代理。
 */
export async function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  const cfg = readConfig()
  const mode = cfg.proxyMode ?? 'auto'
  if (mode === 'system' || mode === 'manual' || mode === 'direct') {
    return chooseSession(mode).fetch(url, init as RequestInit & { bypassCustomProtocolHandlers?: boolean })
  }
  // auto：先直连
  try {
    return await getSession(DIRECT_PARTITION).fetch(
      url,
      init as RequestInit & { bypassCustomProtocolHandlers?: boolean }
    )
  } catch (e) {
    if (!isNetworkError(e)) throw e
    // 直连失败，回退系统代理（VPN / 系统设置）
    return getSession(SYSTEM_PARTITION).fetch(
      url,
      init as RequestInit & { bypassCustomProtocolHandlers?: boolean }
    )
  }
}

/** 单次探测：指定会话能否访问目标站点（HTTP < 500 视为通） */
async function probeOnce(target: string, mode: 'direct' | 'system' | 'manual'): Promise<boolean> {
  try {
    const res = await chooseSession(mode).fetch(target, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6000)
    } as RequestInit & { bypassCustomProtocolHandlers?: boolean })
    return res.status < 500
  } catch {
    return false
  }
}

/**
 * 自动探测：直连重试若干次，全失败则测试系统代理；
 * 系统代理可用时把配置切成 system 并保存，避免后续每个请求都等直连超时。
 * 返回探测过程与最终结论，供首次启动提示窗展示。
 */
export async function probeAutoProxy(): Promise<{
  ok: boolean
  mode: 'direct' | 'system' | 'none'
  switched: boolean
  directAttempts: number
  message: string
}> {
  const cfg = readConfig()
  const host = (cfg.host || '').replace(/\/+$/, '')
  if (!host) {
    return { ok: false, mode: 'none', switched: false, directAttempts: 0, message: '尚未配置服务器地址' }
  }
  const target = `${host}/api/auth/me`

  // 1) 直连重试 3 次
  const DIRECT_RETRIES = 3
  let directAttempts = 0
  for (let i = 0; i < DIRECT_RETRIES; i += 1) {
    directAttempts = i + 1
    if (await probeOnce(target, 'direct')) {
      return {
        ok: true,
        mode: 'direct',
        switched: false,
        directAttempts,
        message: '直连可用，无需代理'
      }
    }
  }

  // 2) 直连失败，测试系统代理（重试 2 次）
  for (let i = 0; i < 2; i += 1) {
    if (await probeOnce(target, 'system')) {
      // 只有当前是 auto 模式才自动切换；用户手动选的模式不覆盖
      const current = readConfig().proxyMode
      let switched = false
      if (current === 'auto') {
        saveConfig({ proxyMode: 'system' })
        await applyDefaultSessionProxy()
        switched = true
      }
      return {
        ok: true,
        mode: 'system',
        switched,
        directAttempts,
        message: switched
          ? '直连不可用，已自动切换到系统代理'
          : '直连不可用，系统代理可用（当前为手动模式，未自动切换）'
      }
    }
  }

  return {
    ok: false,
    mode: 'none',
    switched: false,
    directAttempts,
    message: '直连与系统代理均不可用，请在「设置 → 网络代理」中检查代理设置'
  }
}

/** 测试指定代理模式下能否访问目标站点；manualUrl 传入时测试未保存的草稿地址 */
export async function testProxy(
  mode: 'direct' | 'system' | 'manual',
  manualUrl?: string
): Promise<{
  ok: boolean
  message: string
}> {
  const cfg = readConfig()
  const host = (cfg.host || 'https://api.asmr-300.com').replace(/\/+$/, '')
  try {
    let targetSession: Session
    if (mode === 'manual') {
      const url = (manualUrl ?? cfg.proxyUrl).trim()
      if (!url) return { ok: false, message: '请先填写手动代理地址' }
      // 用一次性内存会话测试，避免测试草稿污染已保存的手动代理会话
      targetSession = session.fromPartition('happiear-proxy-test', { cache: false })
      await targetSession.setProxy({
        mode: 'fixed_servers',
        proxyRules: proxyRulesFromUrl(url),
        proxyBypassRules: 'localhost,127.0.0.1,::1'
      })
    } else {
      targetSession = chooseSession(mode)
    }
    const target = `${host}/api/auth/me`
    const res = await targetSession.fetch(target, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000)
    } as RequestInit & { bypassCustomProtocolHandlers?: boolean })
    // 401/403 也说明网络通了（只是没带 token）
    if (res.status < 500) return { ok: true, message: `连接成功（HTTP ${res.status}）` }
    return { ok: false, message: `服务端返回 HTTP ${res.status}` }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  }
}
