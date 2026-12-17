import type { ReadingProgress, ReaderDocument, ReaderRegion, ReadingAnchor } from './types'

type Position = Pick<ReadingProgress, 'documentId' | 'scrollPercent' | 'regionId' | 'headingId' | 'anchor'>

export function captureAnchor(region: ReaderRegion, offset: number, heading?: string): ReadingAnchor {
  const text = region.textContent
  const start = Math.max(0, Math.min(text.length - 64, Math.round(offset * text.length) - 32))
  return { offset, snippet: text.slice(start, start + 64), heading, index: region.index }
}

export function resolveAnchor(doc: ReaderDocument, progress: Position) {
  const { anchor, regionId, headingId } = progress
  if (!anchor || !progress.scrollPercent || !Number.isFinite(anchor.offset)) return
  const direct = doc.regions.find(region => region.id === regionId)
  if (direct) return { region: direct, offset: anchor.offset }

  // Prefer the original section when boilerplate appears in several chapters.
  const headings = new Map(doc.headings.map(item => [item.regionId, item]))
  let section: ReaderRegion | undefined
  let match: ReaderRegion | undefined
  let score = Infinity
  let inSection = false
  for (const region of doc.regions) {
    const heading = headings.get(region.id)
    if (heading) {
      inSection = heading.id === headingId || heading.text === anchor.heading
      if (inSection && (!section || Math.abs(region.index - anchor.index) < Math.abs(section.index - anchor.index))) section = region
    }
    if (!anchor.snippet) continue
    const exact = region.textContent === anchor.snippet
    if (!exact && (anchor.snippet.length < 8 || !region.textContent.includes(anchor.snippet))) continue
    const distance = Math.abs(region.index - anchor.index)
      + (inSection ? 0 : doc.regions.length * 2) + (exact ? 0 : doc.regions.length)
    if (distance < score) {
      match = region
      score = distance
    }
  }
  if (match) return { region: match, offset: anchor.offset }
  if (section) return { region: section, offset: 0 }
}

export function createProgressWriter(write: (position: Position) => Promise<void>) {
  let pending: Position | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let saving = Promise.resolve()
  function flush() {
    clearTimeout(timer)
    timer = undefined
    const position = pending
    pending = undefined
    if (position) saving = Promise.all([saving, write(position)]).then(() => {})
    return saving
  }
  function schedule(position: Position) {
    if (pending && pending.documentId !== position.documentId) void flush()
    pending = position
    timer ??= setTimeout(flush, 180)
  }
  return { schedule, flush, hasPending: () => Boolean(pending) }
}
