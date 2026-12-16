// @vitest-environment happy-dom
import { createApp, h, nextTick, shallowRef } from 'vue'
import { expect, it, vi } from 'vitest'
import ReaderInk from './ReaderInk.vue'
import { activeInk, arrowDraft, editInk, moveInk, peekInk } from '../readerInk'

vi.mock('../readerInk', async importOriginal => ({
  ...await importOriginal<typeof import('../readerInk')>(),
  inkLines: (range: Range) => [{ x: 0, y: 0, h: 20, w: range.toString().length * 10 }],
  inkOffsetAtPoint: () => 2,
}))

it('keeps symbols and shapes in place while moving and reopening a sticky note', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const kinds = ['strike','box','brace','star','question','alert','done','idea','sticky'] as const
  const items = kinds.map(kind => ({
    id: kind, documentId: 'doc', regionId: 'r', selectedText: 'abcd', color: 'red',
    createdAt: 1, note: kind === 'sticky' ? 'review later' : '', ink: { kind, start: 0 }
  }))
  const move = vi.fn(), edit = vi.fn()
  const app = createApp({ render: () => h('div', [
    h('div', { class: 'region-content' }, 'abcd'), h(ReaderInk, { items })
  ]) })
  app.provide(activeInk, shallowRef())
  app.provide(arrowDraft, shallowRef())
  app.provide(editInk, edit)
  app.provide(peekInk, vi.fn())
  app.provide(moveInk, move)
  app.mount(host)
  try {
    await nextTick()
    expect(host.querySelectorAll('.ink-pin')).toHaveLength(5)
    expect(host.querySelectorAll('.ink-hit')).toHaveLength(3)
    const note = host.querySelector<HTMLButtonElement>('.ink-sticky')!
    expect(note.textContent).toContain('review later')
    note.setPointerCapture = vi.fn()
    note.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientY: 20 }))
    note.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 55 }))
    expect(move).toHaveBeenCalledWith(items.at(-1), { kind:'sticky', start:0, dx:0, dy:35 })
    note.click()
    expect(edit).toHaveBeenCalledWith(items.at(-1), 0, 0)
  } finally {
    app.unmount()
    host.remove()
  }
})

it.each(['marker', 'underline'])('resizes only the %s on a shared range', async kind => {
  const host = document.createElement('div')
  document.body.append(host)
  const items = (['marker', 'underline'] as const).map(id => ({
    id, documentId: 'doc', regionId: 'r', selectedText: 'abcd', color: 'red',
    createdAt: 1, note: '', ink: { kind: id, start: 0 }
  }))
  const move = vi.fn()
  const app = createApp({ render: () => h('div', [
    h('div', { class: 'region-content' }, 'abcd'), h(ReaderInk, { items })
  ]) })
  app.provide(activeInk, shallowRef())
  app.provide(arrowDraft, shallowRef())
  app.provide(editInk, vi.fn())
  app.provide(peekInk, vi.fn())
  app.provide(moveInk, move)
  app.mount(host)
  try {
    await nextTick()
    const ends = () => Array.from(host.querySelectorAll('[data-edge="end"]'))
    expect(ends().map(el => el.getAttribute('cy'))).toEqual(['10', '22'])
    const index = items.findIndex(item => item.id === kind)
    const grip = ends()[index].parentElement!
    grip.setPointerCapture = vi.fn()
    const pointer = (type: string, clientX: number) =>
      grip.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX, button: 0 }))
    pointer('pointerdown', 40)
    pointer('pointermove', 20)
    await nextTick()
    expect(ends().map(el => el.getAttribute('cx'))).toEqual(index ? ['40', '20'] : ['20', '40'])
    pointer('pointerup', 20)
    expect(move).toHaveBeenCalledTimes(1)
    expect(move).toHaveBeenCalledWith(items[index], expect.objectContaining({ kind }), 'ab')
  } finally {
    app.unmount()
    host.remove()
  }
})
