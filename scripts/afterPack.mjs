import { readdirSync, renameSync, existsSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

/** 只保留中文与英文语言包，其余移到同盘临时目录以减小安装包体积 */
export default async function afterPack(context) {
  const localesDir = join(context.appOutDir, 'locales')
  if (!existsSync(localesDir)) return
  const keep = new Set(['zh-CN.pak', 'en-US.pak'])
  // 同盘符目录（appOutDir 在 dist 下，目标也放 dist 下），避免跨设备 rename 失败
  const dest = join(root, 'dist', '_pruned-locales')
  mkdirSync(dest, { recursive: true })
  let removed = 0
  for (const name of readdirSync(localesDir)) {
    if (keep.has(name)) continue
    try {
      renameSync(join(localesDir, name), join(dest, `${Date.now()}-${name}`))
      removed += 1
    } catch {
      // 移动失败不影响打包
    }
  }
  console.log(`[afterPack] 已精简语言包，移走 ${removed} 个，保留中文与英文`)
}
