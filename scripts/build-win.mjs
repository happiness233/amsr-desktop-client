import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const localAppData = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')

// 固定缓存目录，避免 electron-builder 每次重新解析版本、重复下载 Electron
const env = {
  ...process.env,
  ELECTRON_CACHE: join(localAppData, 'electron', 'Cache'),
  ELECTRON_BUILDER_CACHE: join(localAppData, 'electron-builder', 'Cache')
}

const builderBin = join(root, 'node_modules', '.bin', 'electron-builder')
const result = spawnSync(builderBin, ['--win'], {
  cwd: root,
  env,
  stdio: 'inherit',
  shell: true
})
process.exit(result.status ?? 1)
