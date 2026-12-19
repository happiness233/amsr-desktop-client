import { inflateRawSync } from 'zlib'

export interface ZipEntry {
  name: string
  method: number
  compSize: number
  uncompSize: number
  localOffset: number
}

function decodeName(bytes: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    try {
      return new TextDecoder('gbk').decode(bytes)
    } catch {
      return bytes.toString('latin1')
    }
  }
}

/** 极简 ZIP 读取器（仅支持 store / deflate，够用于读取字幕包） */
export function readZip(buf: Buffer): {
  entries: ZipEntry[]
  extract: (entry: ZipEntry) => Buffer
} {
  let eocd = -1
  const min = Math.max(0, buf.length - 22 - 65535)
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP 文件')
  const total = buf.readUInt16LE(eocd + 10)
  let ptr = buf.readUInt32LE(eocd + 16)
  const entries: ZipEntry[] = []

  for (let i = 0; i < total; i++) {
    if (ptr + 46 > buf.length || buf.readUInt32LE(ptr) !== 0x02014b50) break
    const method = buf.readUInt16LE(ptr + 10)
    const compSize = buf.readUInt32LE(ptr + 20)
    const uncompSize = buf.readUInt32LE(ptr + 24)
    const nameLen = buf.readUInt16LE(ptr + 28)
    const extraLen = buf.readUInt16LE(ptr + 30)
    const commentLen = buf.readUInt16LE(ptr + 32)
    const localOffset = buf.readUInt32LE(ptr + 42)
    const nameBytes = buf.subarray(ptr + 46, ptr + 46 + nameLen)
    const name = decodeName(nameBytes).replace(/\\/g, '/')
    entries.push({ name, method, compSize, uncompSize, localOffset })
    ptr += 46 + nameLen + extraLen + commentLen
  }

  const extract = (entry: ZipEntry): Buffer => {
    const off = entry.localOffset
    if (off + 30 > buf.length || buf.readUInt32LE(off) !== 0x04034b50) {
      throw new Error('ZIP 文件损坏')
    }
    const nameLen = buf.readUInt16LE(off + 26)
    const extraLen = buf.readUInt16LE(off + 28)
    const start = off + 30 + nameLen + extraLen
    const data = buf.subarray(start, start + entry.compSize)
    if (entry.method === 0) return Buffer.from(data)
    if (entry.method === 8) return inflateRawSync(data)
    throw new Error('不支持的 ZIP 压缩方式')
  }

  return { entries, extract }
}
