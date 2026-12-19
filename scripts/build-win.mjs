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
if (result.status !== 0) process.exit(result.status ?? 1)

// electron-builder 生成的 latest.yml 不含 releaseNotes，
// 而客户端更新弹窗读的正是这个字段。把 release-notes.txt 注入进去。
try {
  const { readFileSync, writeFileSync, existsSync } = await import('node:fs')
  const notesPath = join(root, 'release-notes.txt')
  const latestPath = join(root, 'dist', 'latest.yml')
  if (existsSync(notesPath) && existsSync(latestPath)) {
    const notes = readFileSync(notesPath, 'utf-8').trim()
    const esc = notes
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\r?\n/g, '\\n')
    let yaml = readFileSync(latestPath, 'utf-8')
    const line = `releaseNotes: "${esc}"\n`
    yaml = /^releaseNotes:.*\n/m.test(yaml)
      ? yaml.replace(/^releaseNotes:.*\n/m, line)
      : yaml.replace(/\n*$/, '\n') + line
    writeFileSync(latestPath, yaml, 'utf-8')
    console.log('[build-win] 已将 release-notes.txt 注入 latest.yml')
  }
} catch (e) {
  console.warn('[build-win] 注入更新说明失败（不影响安装包）:', e)
}
process.exit(0)
