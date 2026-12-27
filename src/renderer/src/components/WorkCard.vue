<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import type { WorkItem, WorkNote } from '../../../shared/types'
import { ICONS } from '../icons'
import { useSession } from '../composables/useSession'
import { useCopy } from '../composables/useCopy'
import { useWorkDurations } from '../composables/useWorkDurations'
import { formatRelease } from '../utils/format'
import { workEditionLabel } from '../utils/edition'

const props = defineProps<{
  work: WorkItem
  removable?: boolean
  selectable?: boolean
  selected?: boolean
  note?: WorkNote | null
  /** 该作品所在歌单名称列表（列表页传入） */
  playlistNames?: string[]
}>()
const emit = defineEmits<{
  (e: 'open', work: WorkItem): void
  (e: 'remove', work: WorkItem): void
  (e: 'select', work: WorkItem): void
  (e: 'note', work: WorkItem): void
}>()

function onCardClick(): void {
  if (props.selectable) emit('select', props.work)
  else emit('open', props.work)
}

const { state: session } = useSession()
const { copyText } = useCopy()
const { text: durationText, ensure: ensureDuration } = useWorkDurations()
const broken = reactive<Record<string, boolean>>({})
const releaseText = computed(() => formatRelease(props.work.release))
const durationKey = computed(() => props.work.id || '')
const shownDuration = computed(() => durationText(durationKey.value))
const editionLabel = computed(() => workEditionLabel(props.work))
const activePlaylists = computed(() => props.playlistNames ?? [])

// 只在卡片进入视口附近时加载时长，避免首屏几十张卡片同时请求音轨接口
const cardEl = ref<HTMLElement | null>(null)
let observer: IntersectionObserver | null = null
onMounted(() => {
  if (!durationKey.value || !cardEl.value || typeof IntersectionObserver === 'undefined') return
  observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      // 每次进入视口都尝试（内部有去重与退避），播放后返回列表能重新读到新缓存
      void ensureDuration(durationKey.value)
    },
    { rootMargin: '200px 0px' }
  )
  observer.observe(cardEl.value)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
})

function brokenKey(): string {
  return props.work.rj || props.work.id || props.work.title
}
function isBroken(): boolean {
  return !!broken[brokenKey()]
}
function markBroken(): void {
  broken[brokenKey()] = true
}

async function openDlsite(): Promise<void> {
  try {
    await window.api.app.openDlsite(props.work.rj)
  } catch {
    // 打开失败时保持当前页面不变
  }
}

async function openOrigin(): Promise<void> {
  try {
    await window.api.app.openOrigin(props.work.rj)
  } catch {
    // 打开失败时保持当前页面不变
  }
}

function copyRj(e: Event): void {
  if (session.nonPrivate) return
  e.stopPropagation()
  void copyText(props.work.rj, 'RJ 号')
}
function copyTitle(e: Event): void {
  if (session.nonPrivate) return
  e.stopPropagation()
  void copyText(props.work.title, '作品名')
}
function copyVas(e: Event): void {
  if (session.nonPrivate) return
  e.stopPropagation()
  void copyText(props.work.vas.join(' / '), '声优')
}
</script>

<template>
  <article
    ref="cardEl"
    class="card"
    :class="{ selected: !!selected }"
    @click="onCardClick"
  >
    <div class="cover" :class="{ masked: session.nonPrivate }">
      <template v-if="session.nonPrivate">
        <div class="masked-tile">
          <span v-html="ICONS.eyeOff"></span>
          <em>封面已隐藏</em>
        </div>
      </template>
      <template v-else>
        <img
          v-if="work.cover && !isBroken()"
          :src="work.cover"
          alt=""
          loading="lazy"
          referrerpolicy="no-referrer"
          @error="markBroken"
        />
        <div v-else class="fallback">{{ work.title.slice(0, 1) }}</div>
        <span
          v-if="!session.nonPrivate"
          class="rj copyable"
          title="点击复制 RJ 号"
          @click="copyRj"
          >{{ work.rj }}</span
        >
        <span class="cover-badges">
          <span v-if="work.hasSubtitle" class="subs">字幕</span>
          <span v-if="editionLabel" class="edition-badge" :title="`语言版本：${editionLabel}`">
            {{ editionLabel }}
          </span>
          <span
            v-if="activePlaylists.length"
            class="playlist-badge"
            :title="`已在歌单：${activePlaylists.join(' / ')}`"
          >
            歌单 {{ activePlaylists.length }}
          </span>
        </span>
        <span class="play" v-html="ICONS.play"></span>
      </template>
      <button
        v-if="removable && !selectable"
        type="button"
        class="remove-btn"
        title="从播放列表移除"
        @click.stop="emit('remove', work)"
      >
        <span v-html="ICONS.closeX"></span>
      </button>
      <button
        v-if="selectable"
        type="button"
        class="select-box"
        :class="{ on: selected }"
        :aria-pressed="!!selected"
        :title="selected ? '取消选择' : '选择'"
        @click.stop="emit('select', work)"
      >
        <span v-if="selected" v-html="ICONS.check"></span>
      </button>
      <button
        v-if="note !== undefined && !selectable"
        type="button"
        class="note-btn"
        :title="note?.text ? `查看 / 编辑备注：${note.text}` : '添加评分与备注'"
        @click.stop="emit('note', work)"
      >
        {{ note?.text ? '已备注' : '备注' }}
      </button>
      <div v-if="work.rj && !selectable && !session.nonPrivate" class="ext-buttons">
        <button
          type="button"
          class="dlsite-btn"
          title="在 DLsite 打开商品页"
          @click.stop="openDlsite"
        >
          DLsite ↗
        </button>
        <button
          type="button"
          class="origin-btn"
          title="在原网站打开作品页"
          @click.stop="openOrigin"
        >
          原网站 ↗
        </button>
      </div>
    </div>
    <div class="card-info">
      <div
        class="card-title copyable"
        :class="{ masked: session.nonPrivate }"
        :title="session.nonPrivate ? '名称已隐藏' : '点击复制作品名'"
        @click="copyTitle"
      >
        {{ session.nonPrivate ? '名称已隐藏' : work.title }}
      </div>
      <div class="card-sub">
        <template v-if="session.nonPrivate">
          <span class="masked-text">标签已隐藏</span>
        </template>
        <template v-else>
          <template v-if="work.circle">
            <span class="ellipsis">{{ work.circle }}</span>
            <span v-if="work.tags.length" class="sep">·</span>
          </template>
          <span v-if="work.tags.length" class="ellipsis">{{ work.tags.join(' / ') }}</span>
        </template>
      </div>
      <div v-if="work.vas.length" class="card-vas">
        <span class="vas-label">声优</span>
        <span v-if="session.nonPrivate" class="masked-text">声优已隐藏</span>
        <span
          v-else
          class="ellipsis copyable"
          title="点击复制声优"
          @click="copyVas"
          >{{ work.vas.join(' / ') }}</span
        >
      </div>
      <div v-if="session.nonPrivate" class="card-date masked">发布时间已隐藏</div>
      <div v-else-if="releaseText" class="card-date">发布 {{ releaseText }}</div>
      <div v-if="session.nonPrivate && shownDuration" class="card-duration masked">
        时长已隐藏
      </div>
      <div v-else-if="shownDuration" class="card-duration">{{ shownDuration }}</div>
      <div v-if="note && (note.rating || note.text)" class="card-note">
        <span v-if="note.rating" class="my-rating">★ {{ note.rating }}</span>
        <span v-if="note.text" class="note-text" :title="note.text">{{ note.text }}</span>
      </div>
    </div>
  </article>
</template>

<style scoped>
.edition-badge,
.playlist-badge {
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 10px;
  line-height: 20px;
  backdrop-filter: blur(8px);
  white-space: nowrap;
}
.edition-badge {
  background: rgba(12, 18, 30, 0.72);
  border: 1px solid rgba(138, 180, 255, 0.35);
  color: var(--accent-strong);
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.playlist-badge {
  background: rgba(12, 18, 30, 0.72);
  border: 1px solid rgba(255, 190, 100, 0.35);
  color: #ffd28a;
}
.card {
  min-width: 0;
  cursor: pointer;
}
.cover {
  position: relative;
  aspect-ratio: 1 / 1;
  border-radius: var(--radius-md);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: linear-gradient(150deg, #17233b, #0c1220);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.35);
  transition: transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 0.22s, border-color 0.22s;
}
.card:hover .cover {
  transform: translateY(-4px);
  box-shadow: 0 18px 38px rgba(0, 0, 0, 0.5);
  border-color: rgba(255, 255, 255, 0.16);
}
.cover img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.card:hover .cover img {
  transform: scale(1.05);
}
.cover::after {
  content: "";
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0) 55%, rgba(0, 0, 0, 0.45) 100%);
}
.cover.masked {
  background: linear-gradient(150deg, rgba(255, 255, 255, 0.05), rgba(255, 255, 255, 0.02));
  border-style: dashed;
  border-color: rgba(255, 255, 255, 0.13);
  box-shadow: none;
}
.cover.masked::after {
  display: none;
}
.card:hover .cover.masked {
  transform: none;
  box-shadow: none;
  border-color: rgba(255, 255, 255, 0.13);
}
.masked-tile {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 7px;
  color: var(--text-3);
  pointer-events: none;
}
.masked-tile em {
  font-style: normal;
  font-size: 11px;
  letter-spacing: 0.4px;
}
.masked-tile :deep(svg) {
  width: 24px;
  height: 24px;
  opacity: 0.8;
}
.fallback {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 72px;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.78);
}
.rj {
  position: absolute;
  z-index: 2;
  top: 9px;
  left: 9px;
  font-size: 10px;
  letter-spacing: 0.4px;
  color: rgba(255, 255, 255, 0.88);
  padding: 3px 7px;
  border-radius: 6px;
  background: rgba(8, 10, 16, 0.5);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, 0.1);
}
.copyable {
  cursor: copy;
}
.copyable:hover {
  text-decoration: underline dotted rgba(138, 180, 255, 0.7);
  text-underline-offset: 3px;
}
.cover-badges {
  position: absolute;
  z-index: 2;
  left: 8px;
  bottom: 8px;
  max-width: calc(100% - 16px);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  pointer-events: none;
}
.subs {
  font-size: 10px;
  line-height: 1;
  padding: 4px 6px;
  border-radius: 6px;
  color: #d7e6ff;
  background: rgba(10, 14, 24, 0.55);
  border: 1px solid rgba(138, 180, 255, 0.3);
  backdrop-filter: blur(8px);
}
.play {
  position: absolute;
  z-index: 2;
  right: 10px;
  bottom: 10px;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: rgba(237, 241, 247, 0.95);
  color: #0b1019;
  display: grid;
  place-items: center;
  opacity: 0;
  transform: translateY(6px) scale(0.9);
  transition: all 0.2s ease;
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.4);
}
.card:hover .play {
  opacity: 1;
  transform: translateY(0) scale(1);
}
.remove-btn {
  position: absolute;
  z-index: 3;
  top: 9px;
  right: 9px;
  width: 26px;
  height: 26px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 50%;
  background: rgba(8, 10, 16, 0.6);
  color: var(--text-2);
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  backdrop-filter: blur(8px);
  transition: all 0.15s;
}
.remove-btn:hover {
  background: rgba(229, 72, 77, 0.85);
  border-color: transparent;
  color: #fff;
}
.card.selected .cover {
  border-color: rgba(138, 180, 255, 0.8);
  box-shadow: 0 0 0 2px rgba(138, 180, 255, 0.35), 0 16px 34px rgba(0, 0, 0, 0.45);
}
.card.selected .card-title {
  color: var(--accent-strong);
}
.select-box {
  position: absolute;
  z-index: 4;
  top: 9px;
  right: 9px;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 1.5px solid rgba(255, 255, 255, 0.55);
  background: rgba(8, 10, 16, 0.55);
  color: #fff;
  display: inline-grid;
  place-items: center;
  padding: 0;
  cursor: pointer;
  backdrop-filter: blur(8px);
  transition: all 0.15s;
}
.select-box:hover {
  border-color: #fff;
  background: rgba(8, 10, 16, 0.75);
}
.select-box.on {
  border-color: transparent;
  background: var(--accent);
  color: var(--accent-ink);
  box-shadow: 0 0 0 2px rgba(138, 180, 255, 0.3);
}
.select-box :deep(svg) {
  width: 14px;
  height: 14px;
  stroke-width: 2.4;
}
.note-btn {
  position: absolute;
  z-index: 4;
  left: 9px;
  bottom: 9px;
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(8, 10, 16, 0.62);
  color: #fff;
  font-size: 10.5px;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s, background 0.15s;
}
.card:hover .note-btn {
  opacity: 1;
}
.note-btn:hover {
  background: rgba(138, 180, 255, 0.3);
}
.ext-buttons {
  position: absolute;
  z-index: 5;
  right: 9px;
  top: 9px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 5px;
  opacity: 0.95;
}
.dlsite-btn,
.origin-btn {
  height: 24px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.28);
  background: rgba(8, 10, 16, 0.82);
  color: #fff;
  font-size: 10.5px;
  line-height: 1;
  cursor: pointer;
  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.35);
  transition: background 0.15s, border-color 0.15s;
}
.dlsite-btn:hover {
  background: rgba(255, 122, 69, 0.9);
  border-color: transparent;
}
.origin-btn:hover {
  background: rgba(138, 180, 255, 0.85);
  border-color: transparent;
}
.card-info {
  padding: 9px 2px 0;
}
.card-title {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.card-title.masked {
  color: var(--text-3);
  letter-spacing: 0.6px;
  font-weight: 400;
}
.card-sub {
  margin-top: 5px;
  font-size: 11px;
  color: var(--text-3);
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.card-sub .ellipsis {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.card-sub .sep {
  flex: 0 0 auto;
  opacity: 0.5;
}
.card-sub .masked-text {
  color: var(--text-3);
  letter-spacing: 0.4px;
}
.card-vas {
  margin-top: 5px;
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 11px;
  color: var(--text-2);
}
.card-vas .vas-label {
  flex: 0 0 auto;
  font-size: 9.5px;
  line-height: 1;
  padding: 2.5px 5px;
  border-radius: 4px;
  color: var(--accent-strong);
  background: rgba(138, 180, 255, 0.12);
  border: 1px solid rgba(138, 180, 255, 0.24);
  letter-spacing: 0.3px;
}
.card-vas .ellipsis {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.card-vas .masked-text {
  color: var(--text-3);
  letter-spacing: 0.4px;
}
.card-date {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 5px;
  font-size: 10.5px;
  line-height: 1.3;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.2px;
  white-space: nowrap;
}
.card-date::before {
  content: "";
  width: 5px;
  height: 5px;
  flex: 0 0 5px;
  border-radius: 50%;
  background: rgba(138, 180, 255, 0.65);
}
.card-date.masked {
  letter-spacing: 0.4px;
}
.card-date.masked::before {
  background: rgba(255, 255, 255, 0.18);
}
.card-duration {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 5px;
  font-size: 10.5px;
  line-height: 1.3;
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.2px;
  white-space: nowrap;
}
.card-duration::before {
  content: "";
  width: 5px;
  height: 5px;
  flex: 0 0 5px;
  border-radius: 50%;
  background: rgba(110, 231, 183, 0.7);
}
.card-duration.masked {
  color: var(--text-3);
  letter-spacing: 0.4px;
}
.card-duration.masked::before {
  background: rgba(255, 255, 255, 0.18);
}
.card-note {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 5px;
  min-width: 0;
  font-size: 10.5px;
}
.my-rating {
  flex: 0 0 auto;
  color: #ffbe64;
  font-weight: 600;
}
.note-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-3);
}
</style>
