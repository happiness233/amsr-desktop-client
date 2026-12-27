import { computed, ref } from 'vue'
import type { PlaylistItem, WorkItem } from '../../../shared/types'

const playlists = ref<PlaylistItem[]>([])
let loaded = false
let loading: Promise<void> | null = null

export function usePlaylistMeta() {
  async function ensureLoaded(force = false): Promise<void> {
    if (loaded && !force) return
    if (loading && !force) return loading
    loading = (async () => {
      try {
        const res = await window.api.playlists.list()
        if (res.ok && res.data) {
          playlists.value = res.data.playlists.filter(
            (p) => !p.name.startsWith('__SYS_PLAYLIST')
          )
          loaded = true
        }
      } catch {
        // 忽略：徽标不是核心功能
      } finally {
        loading = null
      }
    })()
    return loading
  }

  /** 传给作品列表接口的 withPlaylistStatus[]，限制数量避免请求过长 */
  // 服务端最多接受 12 个 withPlaylistStatus 参数，超出会报 Invalid value
  const badgeIds = computed(() => playlists.value.slice(0, 12).map((p) => p.id))

  function namesForWork(work: WorkItem): string[] {
    const status = work.playlistStatus
    if (!status) return []
    return playlists.value.filter((p) => status[p.id]).map((p) => p.name)
  }

  return { playlists, ensureLoaded, badgeIds, namesForWork }
}
