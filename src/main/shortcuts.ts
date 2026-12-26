import { globalShortcut } from 'electron'
import { formatShortcut } from '../shared/shortcuts'
import type { ShortcutApplyResult, ShortcutFailure, ShortcutsConfig } from '../shared/types'
import { readConfig } from './config'
import { sendCommand } from './tray'
import type { MainCommand } from './tray'

interface ShortcutAction {
  key: keyof ShortcutsConfig
  label: string
  command: MainCommand
}

const ACTIONS: ShortcutAction[] = [
  { key: 'togglePlay', label: '播放 / 暂停', command: 'toggle-play' },
  { key: 'prev', label: '上一首', command: 'prev' },
  { key: 'next', label: '下一首', command: 'next' },
  { key: 'toggleLyric', label: '桌面歌词开关', command: 'toggle-lyric' },
  { key: 'toggleWindow', label: '显示 / 隐藏主窗口', command: 'toggle-window' }
]

/** 按当前配置（可附带临时覆盖）注册全部全局快捷键；返回注册失败的项 */
export function applyShortcuts(patch?: Partial<ShortcutsConfig>): ShortcutApplyResult {
  globalShortcut.unregisterAll()
  const cfg = { ...readConfig().shortcuts, ...(patch ?? {}) }
  const failed: ShortcutFailure[] = []

  for (const action of ACTIONS) {
    const accelerator = (cfg[action.key] ?? '').trim()
    if (!accelerator) continue
    try {
      const ok = globalShortcut.register(accelerator, () => sendCommand(action.command))
      if (!ok) {
        failed.push({ action: action.key, label: action.label, accelerator })
      }
    } catch {
      failed.push({ action: action.key, label: action.label, accelerator })
    }
  }

  if (failed.length > 0) {
    const text = failed.map((f) => `${f.label}（${formatShortcut(f.accelerator)}）`).join('、')
    return {
      ok: false,
      message: `以下快捷键被其他程序占用或格式无效：${text}`,
      failed
    }
  }
  return { ok: true, message: '全局快捷键已生效', failed }
}

export function unregisterShortcuts(): void {
  try {
    globalShortcut.unregisterAll()
  } catch {
    // 忽略退出时注销失败
  }
}
