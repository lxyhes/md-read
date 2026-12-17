import { expect, it } from 'vitest'
import { parseMarkdown } from './parser'
import { captureAnchor, resolveAnchor } from './readingProgress'

const parse = (source: string) => parseMarkdown('book.md', source)
const original = parse('# Chapter\n\nThe original paragraph.')
const position = {
  documentId: original.id, regionId: original.regions[1].id, headingId: original.headings[0].id,
  scrollPercent: .45, anchor: captureAnchor(original.regions[1], .37, 'Chapter'),
}

it('keeps the relative position in the same block after reflow', () => {
  expect(resolveAnchor(original, position)).toEqual({ region: original.regions[1], offset: .37 })
})

it('finds moved text in its own chapter even with a duplicate earlier', () => {
  const changed = parse('# Intro\n\nThe original paragraph.\n\n# Chapter\n\nThe original paragraph. More.')
  expect(resolveAnchor(changed, position)).toEqual({ region: changed.regions[3], offset: .37 })
})

it('uses the chapter after the paragraph disappears, then falls back to percentage', () => {
  const changed = parse('Intro\n\n# Chapter\n\nReplacement')
  expect(resolveAnchor(changed, position)).toEqual({ region: changed.regions[1], offset: 0 })
  expect(resolveAnchor(parse('# Replacement'), position)).toBeUndefined()
  expect(resolveAnchor(original, { ...position, anchor: undefined })).toBeUndefined()
  expect(resolveAnchor(original, { ...position, scrollPercent: 0 })).toBeUndefined()
})
