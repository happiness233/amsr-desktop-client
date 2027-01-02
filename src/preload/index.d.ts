import type {
  AppCommand,
  Aria2TasksResult,
  AppConfig,
  CategoriesResult,
  CategoryKind,
  CheckResult,
  DesktopLyricPayload,
  DialogResult,
  HistoryItem,
  HistoryResult,
  HostSpeedResult,
  IdsResult,
  LocalLibraryResult,
  LocalSubtitlesResult,
  LoginParam,
  LoginResult,
  LyricStyle,
  LyricWindowState,
  MediaProbeInfo,
  MediaRouteChoice,
  PlaylistCreateParam,
  PlaylistListResult,
  PlaylistUpdateParam,
  Result,
  SameEditionMatch,
  ShortcutApplyResult,
  SubtitleResult,
  SwitchHostResult,
  TrayStatePayload,
  TracksResult,
  WorkDuration,
  WorkItem,
  UpdaterStatus,
  WorksListResult,
  WorksQuery
} from '../shared/types'

export interface ApiErrorDetail {
  message: string
  channel: string
  auth: boolean
  network: boolean
}

export interface HappiEarApi {
  settings: {
    get(): Promise<AppConfig>
    save(patch: Partial<AppConfig>): Promise<AppConfig>
    switchHost(host: string): Promise<SwitchHostResult>
  }
  auth: {
    login(param: LoginParam): Promise<LoginResult>
    check(): Promise<CheckResult>
    verifyHost(): Promise<CheckResult>
  }
  hosts: {
    speed(hosts: string[]): Promise<HostSpeedResult[]>
  }
  works: {
    list(query: WorksQuery): Promise<WorksListResult>
    sameEdition(work: WorkItem, force?: boolean): Promise<SameEditionMatch[]>
    onSameEditionChanged(cb: () => void): () => void
  }
  playlists: {
    list(): Promise<PlaylistListResult>
    workStatus(workId: string): Promise<PlaylistListResult>
  }
  tracks: {
    list(workId: string): Promise<TracksResult>
  }
  durations: {
    get(ids: string[]): Promise<Record<string, WorkDuration>>
    fetch(workId: string): Promise<WorkDuration | null>
  }
  media: {
    openExternal(url: string): Promise<Result>
    fileUrl(path: string): Promise<string>
    prepare(url: string, force?: boolean): Promise<MediaRouteChoice>
    recover(url: string): Promise<MediaRouteChoice>
    reset(): Promise<void>
    probe(url: string): Promise<MediaProbeInfo>
  }
  proxy: {
    test(mode: 'direct' | 'system' | 'manual', manualUrl?: string): Promise<Result>
    probeAuto(): Promise<{
      ok: boolean
      mode: 'direct' | 'system' | 'none'
      switched: boolean
      directAttempts: number
      message: string
    }>
  }
  subtitles: {
    get(url: string): Promise<SubtitleResult>
    local(rj: string, index: number): Promise<SubtitleResult>
    listLocal(): Promise<LocalSubtitlesResult>
    readLocal(source: string, name: string, file: string): Promise<SubtitleResult>
  }
  localLibrary: {
    list(): Promise<LocalLibraryResult>
  }
  history: {
    list(): Promise<HistoryResult>
    add(item: HistoryItem): Promise<void>
    clear(): Promise<void>
  }
  aria2: {
    test(): Promise<Result>
    add(uris: string[], dir?: string): Promise<Result>
    tasks(): Promise<Aria2TasksResult>
    control(gid: string, action: 'pause' | 'resume' | 'remove' | 'clear'): Promise<Result>
  }
  dialog: {
    chooseFolder(defaultPath?: string): Promise<DialogResult>
  }
  search: {
    works(keyword: string, query?: WorksQuery): Promise<WorksListResult>
  }
  categories: {
    list(kind: CategoryKind): Promise<CategoriesResult>
  }
  favorites: {
    list(query?: WorksQuery): Promise<WorksListResult>
    set(workId: string, rating: number | null): Promise<Result>
    ids(force?: boolean): Promise<IdsResult>
  }
  playlistAliases: {
    get(): Promise<Record<string, string[]>>
    sync(): Promise<Record<string, string[]>>
    list(playlistId: string): Promise<string[]>
    add(playlistId: string, alias: string): Promise<string[]>
    remove(playlistId: string, alias: string): Promise<string[]>
  }
  playlist: {
    works(playlistId: string, query?: WorksQuery): Promise<WorksListResult>
    create(param: PlaylistCreateParam): Promise<Result>
    update(param: PlaylistUpdateParam): Promise<Result>
    remove(id: string): Promise<Result>
    addWorks(id: string, works: string[]): Promise<Result>
    removeWorks(id: string, works: string[]): Promise<Result>
  }
  lyric: {
    control(cmd: 'toggle-play' | 'prev' | 'next'): Promise<void>
    toggle(): Promise<LyricWindowState>
    setLocked(locked: boolean): Promise<LyricWindowState>
    close(): Promise<LyricWindowState>
    getState(): Promise<LyricWindowState>
    push(payload: DesktopLyricPayload): Promise<void>
    getPayload(): Promise<DesktopLyricPayload>
    getStyle(): Promise<LyricStyle>
    setStyle(style: LyricStyle): Promise<LyricStyle>
    resize(width: number, height: number, persist?: boolean): Promise<void>
    onStyle(cb: (style: LyricStyle) => void): () => void
    onData(cb: (payload: DesktopLyricPayload) => void): () => void
    onState(cb: (state: LyricWindowState) => void): () => void
  }
  backup: {
    export(): Promise<Result>
    import(): Promise<Result>
  }
  window: {
    minimize(): Promise<void>
    toggleMaximize(): Promise<boolean>
    close(): Promise<void>
    setAlwaysOnTop(value: boolean): Promise<boolean>
    setMini(mini: boolean): Promise<boolean>
  }
  app: {
    setState(payload: Partial<TrayStatePayload>): Promise<void>
    openDlsite(rj: string): Promise<Result>
    openOrigin(rj: string): Promise<Result>
    copy(text: string): Promise<Result>
    applyShortcuts(): Promise<ShortcutApplyResult>
    onApiError(cb: (detail: ApiErrorDetail) => void): () => void
    onCommand(cb: (cmd: AppCommand) => void): () => void
  }
  updater: {
    status(): Promise<UpdaterStatus>
    check(): Promise<UpdaterStatus>
    download(): Promise<UpdaterStatus>
    retry(): Promise<UpdaterStatus>
    install(): Promise<Result>
    skip(version: string): Promise<{ marked: boolean; count: number }>
    onStatus(cb: (status: UpdaterStatus) => void): () => void
  }
  ui: {
    getState<T = unknown>(key: string): T | null
    setState(key: string, value: unknown): void
  }
}

declare global {
  interface Window {
    api: HappiEarApi
  }
}

export {}
