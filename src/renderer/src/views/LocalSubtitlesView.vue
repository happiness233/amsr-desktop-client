<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import type { LocalSubtitleEntry, LocalSubtitlesData } from '../../../shared/types'
import { ICONS } from '../icons'
import { useSession } from '../composables/useSession'

const { state: session } = useSession()

const data = ref<LocalSubtitlesData | null>(null)
const loading = ref(false)
const error = ref('')
const keyword = ref('')
const lrcFolder = ref('')
const lrcZipFolder = ref('')
const configNotice = ref<{ type: 'ok' | 'err'; text: string } | null>(null)
const configBusy = ref(false)

const preview = reactive({
  open: false,
  entry: null as LocalSubtitleEntry | null,
  file: '',
  content: '',
  loading: false,
  error: '',
  lineCount: 0
})

const entries = computed(() => data.value?.entries ?? [])

const filtered = computed(() => {
  const k = keyword.value.trim().toLowerCase()
  if (!k) return entries.value
  return entries.value.filter(
    (e) =>
      e.rj.toLowerCase().includes(k) ||
      e.name.toLowerCase().includes(k) ||
      e.files.some((f) => f.toLowerCase().includes(k))
  )
})

const hasConfig = computed(() => !!(data.value?.zipFolder || data.value?.lrcFolder))

const totalFiles = computed(() => entries.value.reduce((n, e) => n + e.files.length, 0))

const countText = computed(() => {
  if (loading.value) return ''
  if (keyword.value.trim()) return `筛选 ${filtered.value.length} / 共 ${entries.value.length} 部`
  if (entries.value.length === 0) return ''
  return `共 ${entries.value.length} 部作品 · ${totalFiles.value} 个字幕文件`
})

function sourceLabel(source: LocalSubtitleEntry['source']): string {
  return source === 'zip' ? 'ZIP 包' : '文件夹'
}

function displayName(entry: LocalSubtitleEntry): string {
  return session.nonPrivate ? '名称已隐藏' : entry.name
}

function displayRj(entry: LocalSubtitleEntry): string {
  return session.nonPrivate ? '编号已隐藏' : entry.rj
}

function displayFile(file: string): string {
  return session.nonPrivate ? '文件已隐藏' : file
}

async function loadConfig(): Promise<void> {
  try {
    const c = await window.api.settings.get()
    lrcFolder.value = c.lrcFolder
    lrcZipFolder.value = c.lrcZipFolder
  } catch {
    // 忽略加载失败
  }
}

async function pickFolder(target: 'lrcFolder' | 'lrcZipFolder'): Promise<void> {
  const current = target === 'lrcFolder' ? lrcFolder.value : lrcZipFolder.value
  try {
    const res = await window.api.dialog.chooseFolder(current)
    if (res.canceled || !res.path) return
    if (target === 'lrcFolder') lrcFolder.value = res.path
    else lrcZipFolder.value = res.path
  } catch {
    // 忽略
  }
}

async function saveConfig(): Promise<void> {
  if (configBusy.value) return
  configBusy.value = true
  configNotice.value = null
  try {
    const c = await window.api.settings.save({
      lrcFolder: lrcFolder.value,
      lrcZipFolder: lrcZipFolder.value
    })
    lrcFolder.value = c.lrcFolder
    lrcZipFolder.value = c.lrcZipFolder
    configNotice.value = { type: 'ok', text: '字幕目录已保存' }
    await load()
  } catch (e) {
    configNotice.value = { type: 'err', text: e instanceof Error ? e.message : String(e) }
  } finally {
    configBusy.value = false
  }
}

async function load(): Promise<void> {
  if (loading.value) return
  loading.value = true
  error.value = ''
  try {
    const res = await window.api.subtitles.listLocal()
    if (res.ok && res.data) {
      data.value = res.data
    } else {
      data.value = null
      error.value = res.message || '扫描本地字幕失败'
    }
  } catch (e) {
    data.value = null
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

async function loadFile(file: string): Promise<void> {
  const entry = preview.entry
  if (!entry || !file) return
  preview.file = file
  preview.loading = true
  preview.error = ''
  preview.content = ''
  preview.lineCount = 0
  try {
    if (session.nonPrivate) return
    const res = await window.api.subtitles.readLocal(entry.source, entry.name, file)
    if (res.ok && res.data) {
      preview.content = res.data.content
      preview.lineCount = res.data.content.split(/\r?\n/).filter((l) => l.trim()).length
    } else {
      preview.error = res.message || '读取字幕失败'
    }
  } catch (e) {
    preview.error = e instanceof Error ? e.message : String(e)
  } finally {
    preview.loading = false
  }
}

function openPreview(entry: LocalSubtitleEntry): void {
  preview.entry = entry
  preview.open = true
  void loadFile(entry.files[0] ?? '')
}

function closePreview(): void {
  preview.open = false
  preview.content = ''
  preview.error = ''
}

watch(
  () => session.nonPrivate,
  () => {
    if (!preview.open) return
    if (session.nonPrivate) {
      preview.content = ''
      preview.lineCount = 0
      preview.loading = false
      preview.error = ''
    } else if (preview.entry && preview.file) {
      void loadFile(preview.file)
    }
  }
)

onMounted(async () => {
  await loadConfig()
  await load()
})
</script>

<template>
  <div class="subtitles">
    <div class="topbar">
      <div class="title-chip">
        <span class="ico" v-html="ICONS.subtitles"></span>
        <span>本地字幕</span>
      </div>
      <button type="button" class="icon-btn" title="重新扫描" :disabled="loading" @click="load">
        <span v-html="ICONS.refresh"></span>
      </button>
    </div>

    <div class="scroll">
      <div class="page-head">
        <div>
          <h1>本地字幕</h1>
          <p>扫描已配置的字幕压缩包文件夹与字幕根文件夹，按 RJ 号自动匹配；播放时优先使用本地字幕，找不到再回退到在线字幕。</p>
        </div>
        <div class="total">{{ countText }}</div>
      </div>

      <!-- 字幕目录配置 -->
      <section class="config-card">
        <div class="card-title">字幕目录</div>
        <div class="config-grid">
          <label class="field">
            <span class="lbl">字幕压缩包文件夹（ZIP）</span>
            <div class="field-row">
              <input
                v-model="lrcZipFolder"
                class="input"
                type="text"
                placeholder="选择存放 zip 字幕包的文件夹"
                spellcheck="false"
              />
              <button type="button" class="btn-ghost" @click="pickFolder('lrcZipFolder')">选择…</button>
            </div>
          </label>
          <label class="field">
            <span class="lbl">字幕根文件夹（每个作品一个子文件夹）</span>
            <div class="field-row">
              <input
                v-model="lrcFolder"
                class="input"
                type="text"
                placeholder="选择字幕根文件夹"
                spellcheck="false"
              />
              <button type="button" class="btn-ghost" @click="pickFolder('lrcFolder')">选择…</button>
            </div>
          </label>
        </div>
        <div class="config-actions">
          <button type="button" class="btn-primary" :disabled="configBusy" @click="saveConfig">
            {{ configBusy ? '保存中…' : '保存并重新扫描' }}
          </button>
          <span class="hint">支持 LRC / VTT / SRT，自动识别 UTF-8 / GBK；按 RJ 号匹配</span>
        </div>
        <div v-if="configNotice" class="notice" :class="configNotice.type">{{ configNotice.text }}</div>
      </section>

      <!-- 搜索 -->
      <div v-if="entries.length > 0" class="toolbar">
        <div class="filter">
          <span class="filter-ico" v-html="ICONS.search"></span>
          <input
            v-model="keyword"
            type="text"
            placeholder="搜索 RJ 号、文件夹名或字幕文件名…"
            spellcheck="false"
            aria-label="搜索本地字幕"
          />
          <button
            v-if="keyword"
            type="button"
            class="filter-clear"
            title="清空搜索"
            v-html="ICONS.closeX"
            @click="keyword = ''"
          ></button>
        </div>
      </div>

      <!-- 加载中骨架 -->
      <div v-if="loading" class="grid" aria-hidden="true">
        <div v-for="i in 8" :key="i" class="sub-card skeleton">
          <div class="sk-line w1"></div>
          <div class="sk-line w2"></div>
          <div class="sk-line w3"></div>
        </div>
      </div>

      <!-- 错误 -->
      <div v-else-if="error" class="state">
        <span class="state-ico" v-html="ICONS.alert"></span>
        <div class="state-title">扫描失败</div>
        <div class="state-msg">{{ error }}</div>
        <div class="state-actions">
          <button type="button" class="btn-primary" @click="load">重试</button>
        </div>
      </div>

      <!-- 未配置 -->
      <div v-else-if="!hasConfig" class="state">
        <span class="state-ico" v-html="ICONS.subtitles"></span>
        <div class="state-title">还没有配置本地字幕目录</div>
        <div class="state-msg">
          在上方选择「字幕压缩包文件夹」（每部作品一个 zip）或「字幕根文件夹」（每个作品一个子文件夹）并保存后，这里会列出全部可匹配的字幕。
        </div>
      </div>

      <!-- 目录为空 -->
      <div v-else-if="entries.length === 0" class="state">
        <span class="state-ico" v-html="ICONS.subtitles"></span>
        <div class="state-title">没有扫描到字幕文件</div>
        <div class="state-msg">
          已配置的目录里没有找到 .lrc / .vtt / .srt 字幕。检查目录是否正确，或把字幕放进目录后点右上角重新扫描。
        </div>
        <div class="state-actions">
          <button type="button" class="btn-primary" @click="load">重新扫描</button>
        </div>
      </div>

      <!-- 搜索无结果 -->
      <div v-else-if="filtered.length === 0" class="state">
        <span class="state-ico" v-html="ICONS.search"></span>
        <div class="state-title">没有匹配的字幕条目</div>
        <div class="state-msg">换个 RJ 号或文件名片段试试。</div>
      </div>

      <!-- 字幕条目网格 -->
      <div v-else class="grid">
        <article
          v-for="e in filtered"
          :key="`${e.source}:${e.name}`"
          class="sub-card"
          :class="{ masked: session.nonPrivate }"
          :title="session.nonPrivate ? '非私人模式：已隐藏名称与文件' : e.name"
          @click="openPreview(e)"
        >
          <div class="sub-head">
            <span class="rj-badge">{{ displayRj(e) }}</span>
            <span class="src-badge" :class="e.source">{{ sourceLabel(e.source) }}</span>
          </div>
          <div class="sub-name">{{ displayName(e) }}</div>
          <div class="sub-files">
            <span v-for="f in e.files.slice(0, 3)" :key="f" class="file-chip">
              {{ displayFile(f) }}
            </span>
            <span v-if="e.files.length > 3" class="file-more">+{{ e.files.length - 3 }}</span>
          </div>
          <div class="sub-foot">
            <span>{{ session.nonPrivate ? '字幕已隐藏' : `${e.files.length} 个字幕文件` }}</span>
            <span class="open-hint">预览 →</span>
          </div>
        </article>
      </div>
    </div>

    <!-- 预览弹窗 -->
    <div v-if="preview.open" class="modal-mask" @click.self="closePreview">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-head">
          <div class="mh-left">
            <span v-if="preview.entry" class="rj-badge">{{ displayRj(preview.entry) }}</span>
            <span v-if="preview.entry" class="src-badge" :class="preview.entry.source">
              {{ sourceLabel(preview.entry.source) }}
            </span>
            <span class="mh-file">{{ displayFile(preview.file) }}</span>
          </div>
          <div class="mh-right">
            <span v-if="!session.nonPrivate && !preview.loading && !preview.error && preview.content" class="mh-meta">
              {{ preview.lineCount }} 行
            </span>
            <button type="button" class="icon-btn" title="关闭" v-html="ICONS.closeX" @click="closePreview"></button>
          </div>
        </div>

        <div v-if="preview.entry && preview.entry.files.length > 1" class="file-tabs">
          <button
            v-for="f in preview.entry.files"
            :key="f"
            type="button"
            class="file-tab"
            :class="{ active: preview.file === f }"
            @click="loadFile(f)"
          >
            {{ displayFile(f) }}
          </button>
        </div>

        <div class="modal-body">
          <div v-if="session.nonPrivate" class="modal-note">
            <span class="note-ico" v-html="ICONS.eyeOff"></span>
            <span>非私人模式已开启，字幕内容已隐藏</span>
          </div>
          <div v-else-if="preview.loading" class="modal-note">读取中…</div>
          <div v-else-if="preview.error" class="modal-note err">{{ preview.error }}</div>
          <pre v-else class="content">{{ preview.content }}</pre>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.subtitles {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.topbar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 16px 28px 8px;
}
.title-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 13px;
  border-radius: 999px;
  background: rgba(138, 180, 255, 0.1);
  border: 1px solid rgba(138, 180, 255, 0.22);
  color: var(--accent-strong);
  font-size: 12.5px;
  font-weight: 500;
}
.title-chip .ico {
  display: inline-flex;
}
.btn-ghost {
  height: 30px;
  padding: 0 13px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: transparent;
  color: var(--text-2);
  font-size: 11.5px;
  cursor: pointer;
  transition: all 0.15s;
}
.btn-ghost:hover:not(:disabled) {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.2);
}
.btn-ghost:disabled {
  opacity: 0.5;
}
.icon-btn {
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(255, 255, 255, 0.03);
  color: var(--text-2);
  cursor: pointer;
  transition: all 0.15s;
}
.icon-btn:hover:not(:disabled) {
  color: var(--text);
  background: rgba(255, 255, 255, 0.08);
}
.icon-btn:disabled {
  opacity: 0.5;
  cursor: default;
}
.scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 14px 28px 24px;
}
.page-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  margin-top: 6px;
}
.page-head h1 {
  margin: 0;
  font-size: 26px;
  font-weight: 650;
}
.page-head p {
  margin: 6px 0 0;
  font-size: 12.5px;
  color: var(--text-3);
  line-height: 1.7;
  max-width: 720px;
}
.total {
  font-size: 11.5px;
  color: var(--text-3);
  white-space: nowrap;
  padding-bottom: 4px;
}

.config-card {
  margin-top: 16px;
  padding: 16px 18px;
  border-radius: var(--radius-lg);
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.035);
  backdrop-filter: blur(18px);
}
.card-title {
  margin-bottom: 14px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text);
}
.config-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
.field {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.lbl {
  margin-bottom: 7px;
  font-size: 12px;
  color: var(--text-2);
}
.field-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.input {
  height: 38px;
  width: 100%;
  padding: 0 12px;
  border-radius: var(--radius-sm);
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: rgba(255, 255, 255, 0.04);
  color: var(--text);
  font-size: 12.5px;
  outline: none;
}
.input::placeholder {
  color: var(--text-3);
}
.input:focus {
  border-color: rgba(138, 180, 255, 0.55);
}
.field-row .input {
  flex: 1;
  min-width: 0;
}
.field-row .btn-ghost {
  flex: 0 0 auto;
  height: 38px;
  padding: 0 14px;
  border-radius: var(--radius-sm);
}
.config-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
  flex-wrap: wrap;
}
.hint {
  font-size: 11px;
  color: var(--text-3);
}
.notice {
  margin-top: 10px;
  padding: 8px 11px;
  border-radius: var(--radius-sm);
  font-size: 11.5px;
  line-height: 1.5;
}
.notice.ok {
  border: 1px solid rgba(110, 231, 183, 0.22);
  background: rgba(110, 231, 183, 0.07);
  color: var(--ok);
}
.notice.err {
  border: 1px solid rgba(255, 120, 130, 0.22);
  background: rgba(255, 120, 130, 0.07);
  color: #ff9ea2;
}

.toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 16px;
}
.filter {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 38px;
  flex: 1;
  max-width: 420px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.035);
  transition: border-color 0.15s, background 0.15s;
}
.filter:focus-within {
  border-color: rgba(138, 180, 255, 0.45);
  background: rgba(255, 255, 255, 0.055);
}
.filter-ico {
  display: inline-flex;
  color: var(--text-3);
  flex: 0 0 auto;
}
.filter input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text);
  font-size: 12.5px;
}
.filter input::placeholder {
  color: var(--text-3);
}
.filter-clear {
  display: inline-flex;
  border: 0;
  background: transparent;
  color: var(--text-3);
  cursor: pointer;
  padding: 2px;
}
.filter-clear:hover {
  color: var(--text);
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(248px, 1fr));
  gap: 14px;
  margin-top: 16px;
}
.sub-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 15px 12px;
  border-radius: var(--radius-md);
  border: 1px solid rgba(255, 255, 255, 0.075);
  background: linear-gradient(160deg, rgba(255, 255, 255, 0.055), rgba(255, 255, 255, 0.022));
  backdrop-filter: blur(18px);
  cursor: pointer;
  transition: transform 0.16s, border-color 0.16s, background 0.16s;
  min-width: 0;
}
.sub-card:hover {
  transform: translateY(-2px);
  border-color: rgba(138, 180, 255, 0.35);
  background: linear-gradient(160deg, rgba(138, 180, 255, 0.1), rgba(255, 255, 255, 0.03));
}
.sub-card.masked {
  border-style: dashed;
  opacity: 0.85;
}
.sub-head {
  display: flex;
  align-items: center;
  gap: 7px;
}
.rj-badge {
  font-family: ui-monospace, Consolas, monospace;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.3px;
  color: var(--accent-strong);
  background: rgba(138, 180, 255, 0.12);
  border: 1px solid rgba(138, 180, 255, 0.25);
  border-radius: 6px;
  padding: 2px 7px;
  white-space: nowrap;
}
.src-badge {
  font-size: 10px;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: var(--text-2);
  background: rgba(255, 255, 255, 0.04);
  white-space: nowrap;
}
.src-badge.zip {
  color: #ffd28a;
  border-color: rgba(255, 190, 100, 0.28);
  background: rgba(255, 190, 100, 0.08);
}
.sub-name {
  font-size: 13px;
  font-weight: 550;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sub-files {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  min-height: 22px;
}
.file-chip {
  max-width: 100%;
  font-size: 10.5px;
  color: var(--text-2);
  background: rgba(255, 255, 255, 0.05);
  border-radius: 5px;
  padding: 2px 6px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.file-more {
  font-size: 10.5px;
  color: var(--text-3);
  padding: 2px 4px;
}
.sub-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 2px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.05);
  font-size: 10.5px;
  color: var(--text-3);
}
.open-hint {
  color: var(--text-3);
  transition: color 0.15s;
}
.sub-card:hover .open-hint {
  color: var(--accent-strong);
}

/* 骨架 */
.skeleton {
  cursor: default;
  pointer-events: none;
  gap: 10px;
}
.sk-line {
  height: 12px;
  border-radius: 6px;
  background: linear-gradient(90deg, rgba(255, 255, 255, 0.04), rgba(255, 255, 255, 0.09), rgba(255, 255, 255, 0.04));
  background-size: 200% 100%;
  animation: sk 1.4s ease-in-out infinite;
}
.sk-line.w1 { width: 42%; }
.sk-line.w2 { width: 70%; height: 14px; }
.sk-line.w3 { width: 88%; }
@keyframes sk {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

/* 状态 */
.state {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
  padding: 60px 24px 40px;
}
.state-ico {
  width: 54px;
  height: 54px;
  border-radius: 16px;
  display: grid;
  place-items: center;
  color: var(--accent-strong);
  background: linear-gradient(150deg, rgba(138, 180, 255, 0.16), rgba(255, 255, 255, 0.04));
  border: 1px solid rgba(255, 255, 255, 0.09);
  margin-bottom: 6px;
}
.state-title {
  font-size: 14px;
  font-weight: 550;
  color: var(--text);
}
.state-msg {
  font-size: 12px;
  color: var(--text-3);
  line-height: 1.7;
  max-width: 440px;
}
.state-actions {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}
.btn-primary {
  height: 34px;
  padding: 0 16px;
  border: 0;
  border-radius: var(--radius-sm);
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.btn-primary:hover {
  background: var(--accent-strong);
}

/* 预览弹窗 */
.modal-mask {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: center;
  padding: 34px;
  background: rgba(4, 6, 10, 0.66);
  backdrop-filter: blur(6px);
}
.modal {
  width: min(860px, 100%);
  max-height: 82vh;
  display: flex;
  flex-direction: column;
  border-radius: 18px;
  border: 1px solid rgba(255, 255, 255, 0.11);
  background: rgba(13, 17, 25, 0.96);
  box-shadow: 0 28px 80px rgba(0, 0, 0, 0.55);
  overflow: hidden;
}
.modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
}
.mh-left,
.mh-right {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.mh-file {
  font-size: 12.5px;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mh-meta {
  font-size: 11px;
  color: var(--text-3);
  white-space: nowrap;
}
.file-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 16px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.05);
}
.file-tab {
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: transparent;
  color: var(--text-2);
  font-size: 11px;
  cursor: pointer;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.file-tab:hover {
  color: var(--text);
  border-color: rgba(255, 255, 255, 0.2);
}
.file-tab.active {
  color: var(--accent-strong);
  border-color: rgba(138, 180, 255, 0.45);
  background: rgba(138, 180, 255, 0.12);
}
.modal-body {
  flex: 1;
  min-height: 180px;
  overflow: auto;
  padding: 14px 18px 18px;
}
.content {
  margin: 0;
  font-family: ui-monospace, Consolas, "Microsoft YaHei UI", monospace;
  font-size: 12px;
  line-height: 1.8;
  color: var(--text-2);
  white-space: pre-wrap;
  word-break: break-word;
  user-select: text;
}
.modal-note {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 160px;
  font-size: 12px;
  color: var(--text-3);
}
.modal-note.err {
  color: #ff9ea2;
}
</style>
