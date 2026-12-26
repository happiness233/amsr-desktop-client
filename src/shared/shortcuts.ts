/** 配置里统一用短写法保存（Windows 下 CommandOrControl 等价于 Ctrl） */
export function shortenAccelerator(accelerator: string): string {
  return accelerator.replace(/\bCommandOrControl\b/g, 'Ctrl')
}

/** 把 Electron accelerator 转成界面显示的简短文本 */
export function formatShortcut(accelerator: string): string {
  if (!accelerator) return ''
  return shortenAccelerator(accelerator)
    .split('+')
    .map((part) => {
      switch (part.trim()) {
        case 'Control':
        case 'Ctrl':
          return 'Ctrl'
        case 'Super':
        case 'Meta':
        case 'Command':
          return 'Win'
        case 'Space':
          return 'Space'
        case 'Left':
          return '←'
        case 'Right':
          return '→'
        case 'Up':
          return '↑'
        case 'Down':
          return '↓'
        case 'Escape':
          return 'Esc'
        default:
          return part.trim()
      }
    })
    .join('+')
}
