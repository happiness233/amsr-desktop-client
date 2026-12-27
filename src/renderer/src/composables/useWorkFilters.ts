import { computed, onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import type { WorkItem } from '../../../shared/types'
import { getPlayStats } from './usePlayer'
import { getWorkNotes } from './useWorkNotes'
import { langBucket, workEditionLabel } from '../utils/edition'

export interface WorkFilter {
  rating: 'all' | '4' | '4.5' | '5'
  date: 'all' | '30' | '90' | '365' | 'older'
  listened: 'all' | 'heard' | 'unheard'
  /** 我的评分：all / 1-5 星 / unrated 未评分 */
  mine: 'all' | '1' | '2' | '3' | '4' | '5' | 'unrated'
  /** 语言版本：all / zh-cn / zh-tw / ja / ko / other */
  lang: 'all' | 'zh-cn' | 'zh-tw' | 'ja' | 'ko' | 'other'
}

export function defaultWorkFilter(): WorkFilter {
  return { rating: 'all', date: 'all', listened: 'all', mine: 'all', lang: 'all' }
}

export function isWorkFilterActive(filter: WorkFilter): boolean {
  return (
    filter.rating !== 'all' ||
    filter.date !== 'all' ||
    filter.listened !== 'all' ||
    filter.mine !== 'all' ||
    filter.lang !== 'all'
  )
}

function daysSince(dateText: string): number | null {
  if (!dateText) return null
  const t = Date.parse(dateText)
  if (!Number.isFinite(t)) return null
  return (Date.now() - t) / 86_400_000
}

/** 对当前页作品做组合筛选（评分 / 发布日期 / 已听未听） */
export function useFilteredWorks(works: Ref<WorkItem[]>, filter: Ref<WorkFilter>) {
  const statsVersion = ref(0)

  function onStatsChanged(): void {
    statsVersion.value += 1
  }

  onMounted(() => window.addEventListener('happiear:stats-changed', onStatsChanged))
  onBeforeUnmount(() => window.removeEventListener('happiear:stats-changed', onStatsChanged))

  const list = computed(() => {
    void statsVersion.value
    const heard = new Set(Object.keys(getPlayStats()))
    const notes = getWorkNotes()
    const f = filter.value
    return works.value.filter((work) => {
      if (f.mine !== 'all') {
        const mine = notes[work.id]?.rating ?? (work.userRating ?? null)
        if (f.mine === 'unrated') {
          if (mine) return false
        } else if (mine !== Number(f.mine)) {
          return false
        }
      }
      if (f.lang !== 'all') {
        if (langBucket(workEditionLabel(work)) !== f.lang) return false
      }
      if (f.rating !== 'all') {
        const min = Number(f.rating)
        if (!(Number(work.rate) >= min)) return false
      }
      if (f.date !== 'all') {
        const days = daysSince(work.release)
        if (f.date === 'older') {
          if (days != null && days < 365) return false
        } else if (days == null || days > Number(f.date)) {
          return false
        }
      }
      if (f.listened !== 'all') {
        const has = heard.has(String(work.id))
        if (f.listened === 'heard' && !has) return false
        if (f.listened === 'unheard' && has) return false
      }
      return true
    })
  })

  return { list }
}
