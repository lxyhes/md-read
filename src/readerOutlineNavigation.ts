import type { ReaderDocument } from './types'

export const readerOutlineTopMargin = 16

export function createReaderOutlineNavigation() {
  let arrival: { document: ReaderDocument; viewport: HTMLElement; top: number; regionId: string } | null = null

  return {
    jump(viewport: HTMLElement, document: ReaderDocument, regionId: string, regionClientTop: number) {
      const top = viewport.scrollTop + regionClientTop - viewport.getBoundingClientRect().top - readerOutlineTopMargin
      const maxScroll = Math.max(0, viewport.scrollHeight - viewport.clientHeight)
      viewport.scrollTo({ top: Math.min(maxScroll, Math.max(0, top)), behavior: 'instant' })
      arrival = { document, viewport, top: viewport.scrollTop, regionId }
    },
    landedRegion(viewport: HTMLElement, document: ReaderDocument | null) {
      // The reading probe can be in another section at the same scroll position.
      if (arrival && (arrival.document !== document || arrival.viewport !== viewport || arrival.top !== viewport.scrollTop)) arrival = null
      return arrival?.regionId ?? null
    },
    clear() { arrival = null },
  }
}
