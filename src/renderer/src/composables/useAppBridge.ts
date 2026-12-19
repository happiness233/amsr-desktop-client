import { onMounted, onUnmounted, ref, watch } from 'vue'
import type { AppCommand, TrayStatePayload } from '../../../shared/types'
import { usePlayer } from './usePlayer'
import { useSession } from './useSession'

/**
 * 连接托盘 / 全局快捷键与渲染进程：
 * - 接收主进程发来的播放、切歌、非私人模式命令
 * - 把播放状态、非私人模式、桌面歌词可见性推送给托盘，用于更新菜单与提示
 */
export function useAppBridge(): void {
  const player = usePlayer()
  const ps = player.state
  const { state: session, toggleNonPrivate } = useSession()
  const lyricVisible = ref(false)

  let offCommand: (() => void) | undefined
  let offLyric: (() => void) | undefined

  function buildPayload(): TrayStatePayload {
    const hasTrack = !!ps.current
    const hidden = session.nonPrivate
    return {
      playing: ps.playing,
      hasTrack,
      title: hasTrack && !hidden ? (ps.current?.title ?? '') : '',
      artist: hasTrack && !hidden ? (ps.work?.title ?? '') : '',
      nonPrivate: hidden,
      lyricVisible: lyricVisible.value
    }
  }

  function pushState(): void {
    void window.api.app.setState(buildPayload()).catch(() => undefined)
  }

  async function handleCommand(cmd: AppCommand): Promise<void> {
    switch (cmd) {
      case 'toggle-play':
        player.togglePlay()
        break
      case 'prev':
        player.prev()
        break
      case 'next':
        player.next()
        break
      case 'toggle-nonprivate':
        await toggleNonPrivate(!session.nonPrivate)
        break
    }
  }

  onMounted(() => {
    offCommand = window.api.app.onCommand((cmd) => {
      void handleCommand(cmd)
    })
    offLyric = window.api.lyric.onState((s) => {
      const st = s as { visible?: boolean }
      lyricVisible.value = !!st.visible
    })
    void window.api.lyric
      .getState()
      .then((s) => {
        lyricVisible.value = !!s.visible
      })
      .catch(() => undefined)

    pushState()
  })

  watch(
    () => [
      ps.playing,
      ps.current?.key ?? '',
      ps.current?.title ?? '',
      ps.work?.title ?? '',
      session.nonPrivate,
      lyricVisible.value
    ],
    () => pushState()
  )

  onUnmounted(() => {
    offCommand?.()
    offLyric?.()
  })
}
