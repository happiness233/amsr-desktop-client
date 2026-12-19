/** 轻量内联 SVG 图标库（stroke=currentColor，随文字颜色变化） */
const wrap = (body: string, size = 16): string =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`

export const ICONS: Record<string, string> = {
  discover: wrap('<path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-4.5v-5.5h-5V21H5a1 1 0 0 1-1-1v-8.5Z"/>'),
  search: wrap('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>', 15),
  tags: wrap('<path d="M4 6h16M4 12h16M4 18h10"/>'),
  star: wrap('<path d="M12 20s-7-4.4-7-9.4A4.1 4.1 0 0 1 12 7.8a4.1 4.1 0 0 1 7 2.8C19 15.6 12 20 12 20Z"/>'),
  playlists: wrap('<path d="M4 14V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8M4 14h16v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-4Z"/><path d="M10 10.5 12.5 12 10 13.5v-3Z" fill="currentColor" stroke="none"/>'),
  history: wrap('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  subtitles: wrap('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M7 15h4M7 11h8"/>'),
  downloads: wrap('<path d="M12 4v10m0 0 4-4m-4 4-4-4M5 19h14"/>'),
  library: wrap('<path d="M4 5h5v14H4zM11 5h4v14h-4zM17.5 6.5l3 13.5-3.8.8-3-13.5z"/>'),
  stats: wrap('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  settings: wrap('<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14.3 3h-4.6l-.3 2.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2l.3 2.7h4.6l.3-2.7a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2Z"/>'),
  refresh: wrap('<path d="M20 12a8 8 0 1 1-2.4-5.7M20 4v4h-4"/>'),
  play: wrap('<path d="M8 5.5v13l11-6.5-11-6.5Z" fill="currentColor" stroke="none"/>'),
  prev: wrap('<path d="M7 6h2v12H7V6Zm3.5 6L17 6v12l-6.5-6Z" fill="currentColor" stroke="none"/>'),
  next: wrap('<path d="M17 6h-2v12h2V6ZM13.5 12 7 6v12l6.5-6Z" fill="currentColor" stroke="none"/>'),
  pause: wrap('<path d="M8 5h3v14H8V5Zm5 0h3v14h-3V5Z" fill="currentColor" stroke="none"/>'),
  shuffle: wrap('<path d="M4 7h3l10 10h3M4 17h3l10-10h3M17 4l3 3-3 3M17 14l3 3-3 3"/>'),
  repeat: wrap('<path d="M17 3.5 20 6l-3 2.5M7 20.5 4 18l3-2.5M4 18V9a3 3 0 0 1 3-3h13M20 6v9a3 3 0 0 1-3 3H4"/>'),
  volume: wrap('<path d="M5 9.5v5h3.2l4.3 3.5V6L8.2 9.5H5Z"/><path d="M16 9a4.2 4.2 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>'),
  lyric: wrap('<path d="M4 6h16M4 11h11M4 16h8"/>', 14),
  queue: wrap('<path d="M4 6h16M4 12h16M4 18h10"/>'),
  heart: wrap('<path d="M12 20s-7-4.4-7-9.4A4.1 4.1 0 0 1 12 7.8a4.1 4.1 0 0 1 7 2.8C19 15.6 12 20 12 20Z"/>'),
  music: wrap('<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>'),
  arrowRight: wrap('<path d="m9 6 6 6-6 6"/>', 12),
  check: wrap('<path d="m5 12 4.5 4.5L19 7"/>', 14),
  alert: wrap('<path d="M12 8v5m0 3.5v.2M10.3 4.9 3.2 17.4A2 2 0 0 0 4.9 20h14.2a2 2 0 0 0 1.7-2.6L13.7 4.9a2 2 0 0 0-3.4 0Z"/>', 14),
  eyeOff: wrap('<path d="M3 3l18 18"/><path d="M10.6 5.2A9.7 9.7 0 0 1 12 5c5 0 9 4.5 9 7 0 .9-.5 2-1.4 3.1M6.4 6.6C4.2 8 3 10 3 12c0 2.5 4 7 9 7 1.4 0 2.7-.3 3.9-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>', 14),
  sort: wrap('<path d="M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3"/>', 14),
  chevronDown: wrap('<path d="m6 9 6 6 6-6"/>', 12),
  closeX: wrap('<path d="M6 6l12 12M18 6 6 18"/>', 12),
  lock: wrap('<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>', 14),
  unlock: wrap('<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 7.5-1.8"/>', 14)
}
