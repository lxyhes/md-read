import type { ReaderRegion } from './types'

export const virtualRegionThreshold = 240

function estimatedRegionHeight(region: ReaderRegion) {
  switch (region.type) {
    case 'heading': return 58
    case 'code': return Math.min(560, 92 + region.textContent.split(/\r?\n/).length * 22)
    case 'image': return 320
    case 'mermaid': return 260
    case 'table': return 250
    case 'math': return 140
    case 'list': return 120 + Math.floor(region.textContent.length / 65) * 32
    case 'blockquote': return 150
    case 'footnotes': return 260
    case 'thematic-break': return 70
    default: return 60 + Math.floor(region.textContent.length / 100) * 24
  }
}

export function buildRegionLayout(regions: readonly ReaderRegion[], measured: ReadonlyMap<string, number>, gap = 0, paired?: ReadonlyMap<string, string>) {
  const offsets: number[] = []
  const heights: number[] = []
  let total = 0
  for (const [index, region] of regions.entries()) {
    const height = measured.get(region.id) ?? estimatedRegionHeight(region)
    if (index && paired?.get(region.id) === regions[index - 1].id) {
      const top = offsets[index - 1]
      offsets.push(top)
      heights[index - 1] = Math.max(heights[index - 1], height)
      heights.push(heights[index - 1])
      total = top + heights[index] + (index < regions.length - 1 ? gap : 0)
      continue
    }
    offsets.push(total)
    heights.push(height)
    total += height
    if (index < regions.length - 1) total += gap
  }
  return { regions, offsets, heights, total }
}

export function findVirtualIndex(layout: { offsets: readonly number[] }, target: number) {
  let low = 0
  let high = layout.offsets.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (layout.offsets[middle] <= target) low = middle
    else high = middle - 1
  }
  return low
}

// Keep both halves mounted even before the browser knows the image dimensions.
export function includeImagePartners(regions: readonly ReaderRegion[], start: number, end: number) {
  if (regions[start - 1]?.type === 'image') start--
  if (end < regions.length && regions[end - 1]?.type === 'image') end++
  return { start, end }
}

export function readingPartner(block: HTMLElement) {
  const previous = block.previousElementSibling
  if (!(previous instanceof HTMLElement) || !previous.matches('.region-image, [data-reading-type="image"]')) return
  if (getComputedStyle(block).getPropertyValue('--reading-paired').trim() === '1') {
    return previous.dataset.regionId ?? previous.dataset.editorRegionId
  }
}
