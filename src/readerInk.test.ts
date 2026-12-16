// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { inkLines, inkRange, inkSelection, resizeInk } from './readerInk'
import type { Annotation } from './types'

const item: Annotation = {
  id: 'ink_test', documentId: 'doc', regionId: 'r', selectedText: '月色入户',
  ink: { kind: 'arrow', start: 5, dx: 80, dy: -30 }, color: '#c45039', note: '', createdAt: 1
}

it('anchors the second occurrence across inline formatting and ignores stale offsets', () => {
  const region = document.createElement('article')
  region.innerHTML = '<div class="region-content">月色入户，月色<b>入户</b></div>'
  document.body.append(region)
  const root = region.firstElementChild!
  const range = inkRange(root, item)!
  expect(range.startOffset).toBe(5)
  expect(inkSelection(region, range)).toEqual({ start: 5, text: '月色入户' })
  root.innerHTML = '月色入户，天光入户'
  expect(inkRange(root, item)).toBeUndefined()
  region.remove()
})

it('merges adjacent inline fragments without joining wrapped lines', () => {
  const range = document.createRange()
  range.getClientRects = () => [new DOMRect(10,5,20,16),new DOMRect(30,5,32,16),new DOMRect(10,30,20,16)] as unknown as DOMRectList
  expect(inkLines(range,new DOMRect(10,5,90,90))).toEqual([
    { x:0,y:0,w:52,h:16 }, { x:0,y:25,w:20,h:16 }
  ])
})

const execute = vi.fn(async (_sql: string, _params?: unknown[]) => ({}))
const select = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true }))
vi.mock('@tauri-apps/plugin-sql', () => ({ default: { load: async () => ({ execute, select }) } }))

it('restores arrow geometry from SQLite after loss of the cache and preserves literal notes', async () => {
  const { saveAnnotation, recoverAnnotations, loadAnnotations, deleteAnnotation } = await import('./persistence')
  await saveAnnotation(item)
  expect(loadAnnotations('doc')).toEqual([item])
  const note = execute.mock.calls.at(-1)![1]![5]
  const plain = { ...item, ink: undefined, id: 'legacy', note }
  localStorage.clear()
  select.mockResolvedValueOnce([{ ...item, ink: undefined, note }, plain])
  expect(await recoverAnnotations('doc')).toEqual([item, plain])
  await deleteAnnotation(item)
  expect(loadAnnotations('doc')).toEqual([plain])
  localStorage.clear()
})

it('keeps the pen shape stable across reloads and places arrow tips outside the line', async () => {
  const { penPath, arrowPath } = await import('./readerInk')
  const line = { x: 12, y: 7, w: 134, h: 18 }
  const pen = penPath(line, 'circle', 3)
  expect(pen.fill).toMatch(/^M.*Z$/)
  expect(pen).toEqual(penPath(line, 'circle', 3))
  expect(pen.fill).not.toBe(penPath(line, 'circle', 6).fill)
  expect(penPath(line, 'underline', 3).fill).not.toMatch(/NaN|Infinity/)
  expect(arrowPath(45, 4, 70, -35, 24)).toContain('L45 4 ')
  expect(arrowPath(45, 4, 70, 60, 24)).toContain('L45 28 ')
})

it('resizes either edge across bold text without changing the old mark or its pen shape', () => {
  const text = '已实现表头自动吸顶。'
  const original = { ...item, selectedText: '表头自动', ink: { kind: 'circle' as const, start: 3 } }
  const right = resizeInk(original, text, 'end', 9)!
  expect(right.selectedText).toBe('表头自动吸顶')
  const both = resizeInk(right, text, 'start', 0)!
  expect(both.selectedText).toBe('已实现表头自动吸顶')
  expect(both.ink.seed).toBe(7)
  expect(both.id).toBe(original.id)
  expect(original.selectedText).toBe('表头自动')
  expect(resizeInk(both, text, 'start', 5)?.selectedText).toBe('自动吸顶')
  expect(resizeInk(original, text, 'end', 3)).toBeUndefined()
  expect(resizeInk(original, text, 'start', 8)).toBeUndefined()
  expect(resizeInk(item, text, 'end', 9)).toBeUndefined()
})

it('recovers pen styles and margin notes from SQLite independently of browser storage', async () => {
  const { saveAnnotation, recoverAnnotations } = await import('./persistence')
  const pens = ['marker','wave','double','star','margin','strike','box','brace','question','alert','done','idea','sticky'] as const
  const marks = pens.map(kind => ({
    ...item, id: 'ink_' + kind, ink: { kind, start: 5, weight: 1.3, opacity: .65, ...(kind === 'sticky' ? { dx:-45, dy:18 } : {}) },
    note: kind === 'margin' || kind === 'sticky' ? '第一行\n“月色入户”' : ''
  }))
  const rows = []
  for (const mark of marks) {
    await saveAnnotation(mark)
    rows.push({ ...mark, ink: undefined, note: execute.mock.calls.at(-1)![1]![5] })
  }
  localStorage.clear()
  select.mockResolvedValueOnce(rows)
  expect(await recoverAnnotations('doc')).toEqual(marks)
  localStorage.clear()
})

it('keeps pins separate from text strokes and traces both passes of a double line', async () => {
  const { inkGroup, penPath } = await import('./readerInk')
  const line = { x: 10, y: 11, w: 100, h: 18 }
  expect(penPath(line,'double',4).centre.split('M')).toHaveLength(3)
  expect(penPath(line,'wave',4).centre).not.toEqual(penPath(line,'underline',4).centre)
  expect(new Set((['wave','marker','star','margin','arrow'] as const).map(inkGroup)).size).toBe(4)
})

it('expands a single circle vertically across list rows and shrinks it without losing its colour', async () => {
  const { resizeCircle, circleBounds } = await import('./readerInk')
  const rows = [0,1,2].map(i => ({ start:i*2, end:i*2+2, top:i*30, bottom:i*30+20 }))
  const text = '春风夏雨秋月'
  const original = { ...item, selectedText:'夏雨', ink:{ kind:'circle' as const, start:2 } }
  const taller = resizeCircle(original,text,rows,'bottom',55)!
  expect(taller.selectedText).toBe('夏雨')
  expect(taller.ink.spaceBelow).toBe(.25)
  expect(circleBounds([{x:5,y:30,w:32,h:20}],taller.ink).h).toBe(25)
  const down = resizeCircle(taller,text,rows,'bottom',80)!
  expect(down.selectedText).toBe('夏雨秋月')
  const up = resizeCircle(down,text,rows,'top',0)!
  expect(up.selectedText).toBe(text)
  expect(up.ink.start).toBe(0)
  expect(up.color).toBe(original.color)
  expect(resizeCircle(up,text,rows,'bottom',50)?.selectedText).toBe('春风夏雨')
  expect(resizeCircle(up,text,rows,'bottom',-50)?.selectedText).toBe('春风')
})
