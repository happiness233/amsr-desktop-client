import type { PlaylistItem, WorkItem } from '../../shared/types'

export type TabType =
  | 'discover'
  | 'search'
  | 'tags'
  | 'star'
  | 'playlists'
  | 'playlist-detail'
  | 'history'
  | 'subtitles'
  | 'downloads'
  | 'local-library'
  | 'stats'
  | 'settings'
  | 'detail'
  | 'nowplaying'

export interface TabState {
  id: string
  type: TabType
  title: string
  work?: WorkItem | null
  playlist?: PlaylistItem | null
  searchSeed?: string
}

/** 侧边栏 / 固定单例页面（同一时间只开一个标签） */
export const DIRECT_TYPES: TabType[] = [
  'discover',
  'search',
  'tags',
  'star',
  'playlists',
  'history',
  'subtitles',
  'downloads',
  'local-library',
  'stats',
  'settings'
]

export const SECTION_TITLES: Record<string, string> = {
  discover: '全部',
  search: '搜索',
  tags: '分类标签',
  star: '我的收藏',
  playlists: '播放列表',
  history: '播放历史',
  subtitles: '本地字幕',
  downloads: '下载',
  'local-library': '本地曲库',
  stats: '听歌统计',
  settings: '设置',
  nowplaying: '正在播放'
}
