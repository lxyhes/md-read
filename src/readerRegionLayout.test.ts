import { expect, it } from 'vitest'
import { buildRegionLayout, findVirtualIndex, includeImagePartners } from './readerRegionLayout'
import type { ReaderRegion } from './types'

const regions = Array.from({ length: 600 }, (_, index): ReaderRegion => ({
  id: String(index), index, type: index % 2 ? 'paragraph' : 'image',
  textContent: '', html: '', documentId: 'notes', sourceStart: index, sourceEnd: index + 1,
}))
const pairs = new Map(regions.filter(r => r.index % 2).map(r => [r.id, String(r.index - 1)]))

it.each([[520, 90], [90, 520]])('counts each %i/%i row once and keeps deep scroll targets aligned', (image, notes) => {
  const sizes = new Map(regions.map(r => [r.id, r.index % 2 ? notes : image]))
  const layout = buildRegionLayout(regions, sizes, 8, pairs)
  expect(layout.total).toBe(300 * 528 - 8)
  expect(layout.offsets.slice(498, 501)).toEqual([249 * 528, 249 * 528, 250 * 528])
  expect(layout.heights.slice(498, 500)).toEqual([520, 520])
  expect(findVirtualIndex(layout, 249 * 528 + 500)).toBe(499)
  expect(buildRegionLayout(regions, sizes, 8).total).toBe(300 * (520 + 90 + 16) - 8)
})

it('ignores cached partners when the image has been folded away', () => {
  const layout = buildRegionLayout([regions[0], regions[3]], new Map(), 4, pairs)
  expect(layout.offsets).toEqual([0, 324])
})

it('keeps image and note partners mounted at both virtual window edges', () => {
  expect(includeImagePartners(regions, 101, 201)).toEqual({ start: 100, end: 202 })
  expect(includeImagePartners(regions, 0, 600)).toEqual({ start: 0, end: 600 })
})
