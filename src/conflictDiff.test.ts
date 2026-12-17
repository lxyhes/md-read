import { expect, it } from 'vitest'
import { conflictParts } from './conflictDiff'

it('aligns edits, deletions and additions without losing empty lines', () => {
  const left = 'intro\nold\n\nkeep\nremoved\nend\n'
  const right = 'intro\nnew\n\nkeep\nend\nextra'
  const parts = conflictParts(left, right)
  expect(parts.filter(p => p.changed)).toHaveLength(3)
  expect(parts.map(p => p.disk).join('')).toBe(left)
  expect(parts.map(p => p.draft).join('')).toBe(right)
  expect(parts.map(p => p.disk === 'old\n' ? p.disk : p.draft).join('')).toBe('intro\nold\n\nkeep\nend\nextra')
})

it('ignores line ending format but preserves final newline changes', () => {
  expect(conflictParts('a\r\n', 'a\n').some(p => p.changed)).toBe(false)
  expect(conflictParts('a', 'a\n').some(p => p.changed)).toBe(true)
})
