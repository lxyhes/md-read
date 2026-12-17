import type { ReaderDocument, ReadingProgress } from './types'

export function readingTimeLabel(timestamp: number, now: number, precise = false) {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  const today = new Date(now)
  const two = (n: number) => String(n).padStart(2, '0')
  const clock = `${two(date.getHours())}:${two(date.getMinutes())}`
  const minutes = Math.floor((now - timestamp) / 60000)
  if (date.toDateString() === today.toDateString()) {
    if (precise) return `今天 ${clock}`
    if (minutes < 1) return '刚刚'
    return minutes < 60 ? `${minutes} 分钟前` : `${Math.floor(minutes / 60)} 小时前`
  }
  const year = today.getFullYear() === date.getFullYear() ? '' : `${date.getFullYear()}年`
  today.setDate(today.getDate() - 1)
  const day = date.toDateString() === today.toDateString() ? '昨天' : `${year}${date.getMonth() + 1}月${date.getDate()}日`
  return precise ? `${day} ${clock}` : day
}

export function recentEntry(document: ReaderDocument, progress?: ReadingProgress | null) {
  const fraction = Math.min(1, Math.max(0, progress?.scrollPercent || 0))
  const finished = fraction >= .999
  const percent = finished ? 100 : fraction ? Math.min(99, Math.max(1, Math.round(fraction * 100))) : 0
  return { document, progress, fraction, percent, finished, updatedAt: progress?.updatedAt ?? 0 }
}

export function resumeDetails(entry: ReturnType<typeof recentEntry>) {
  const { document, progress, fraction, finished } = entry
  const chapter = progress?.anchor?.heading || (progress?.headingId
    ? document.headings.find(item => item.id === progress.headingId)?.text : undefined)
  const remaining = Math.max(1, Math.ceil(document.estimatedReadMinutes * (1 - fraction) - 1e-9))
  return {
    ...entry,
    chapter: chapter && chapter !== document.title ? chapter : '',
    duration: finished ? '已读完' : fraction ? `预计剩余 ${remaining} 分钟` : `全文约 ${remaining} 分钟`,
  }
}
