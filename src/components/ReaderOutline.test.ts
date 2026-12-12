// @vitest-environment happy-dom
import { createApp, nextTick, ref, h } from 'vue'
import { expect, it, vi } from 'vitest'
import ReaderOutline from './ReaderOutline.vue'

it('keeps search paths, focused chapters and manual folds independent', async () => {
  const headings = ['概述 00:00', '检索 03:13', '知识库 01:03:23', '应用', '示例'].map((text, i) => ({
    id: String(i), regionId: 'r' + i, sourceLineStart: i, depth: [2, 4, 5, 2, 3][i], text,
  }))
  const current = ref('2')
  const onJump = vi.fn()
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(() => h(ReaderOutline, { headings, label: '大纲', activeHeadingId: current.value, onJump }))
  app.mount(host)
  const rows = () => [...host.querySelectorAll<HTMLElement>('[data-outline-id]')].map(el => el.dataset.outlineId)
  const click = async (selector: string) => {
    host.querySelector<HTMLButtonElement>(selector)!.click()
    await nextTick()
  }
  try {
    expect(host.querySelectorAll('.outline-time')[2].textContent).toBe('01:03:23')
    await click('.outline-levels button:nth-child(2)')
    expect(rows()).toEqual(['0', '1', '3', '4'])
    await click('[aria-pressed="false"]')
    expect(rows()).toEqual(['0', '1', '2', '3'])
    current.value = '4'
    await nextTick()
    expect(rows()).toEqual(['0', '3', '4'])
    await click('[aria-pressed="true"]')
    expect(rows()).toEqual(['0', '1', '3', '4'])
    const input = host.querySelector('input')!
    input.value = '知识'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(rows()).toEqual(['0', '1', '2'])
    expect(host.querySelector('mark')?.textContent).toBe('知识')
    for (const key of ['ArrowDown', 'Enter', 'Escape']) {
      input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      await nextTick()
    }
    expect(onJump).toHaveBeenCalledWith('r2')
    expect(rows()).toEqual(['0', '1', '3', '4'])
    current.value = '2'
    await nextTick()
    await click('[aria-label="回到当前阅读位置"]')
    expect(rows()).toEqual(['0', '1', '2', '3', '4'])
  } finally {
    app.unmount()
    host.remove()
  }
})

it('smoothly follows offscreen headings, leaves visible ones alone and centers on request', async () => {
  const headings = ['甲', '乙', '丙'].map((text, i) => ({
    id: String(i), regionId: 'r' + i, sourceLineStart: i, depth: 1, text,
  }))
  const current = ref('0')
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(() => h(ReaderOutline, { headings, label: '大纲', activeHeadingId: current.value }))
  app.mount(host)
  try {
    const panel = host.querySelector<HTMLElement>('.outline-list')!
    Object.defineProperties(panel, { clientHeight: { value: 100 }, scrollHeight: { value: 500 } })
    const scroll = vi.spyOn(panel, 'scrollTo').mockImplementation(() => {})
    const rows = panel.querySelectorAll<HTMLElement>('.outline-row')
    rows[1].getBoundingClientRect = () => new DOMRect(0, 40, 120, 30)
    rows[2].getBoundingClientRect = () => new DOMRect(0, 200, 120, 30)
    current.value = '1'
    await nextTick()
    expect(scroll).not.toHaveBeenCalled()
    current.value = '2'
    await nextTick()
    expect(scroll).toHaveBeenCalledWith({ top: 130, behavior: 'smooth' })
    host.querySelector<HTMLButtonElement>('[aria-label="回到当前阅读位置"]')!.click()
    await nextTick()
    expect(scroll).toHaveBeenLastCalledWith({ top: 165, behavior: 'smooth' })
    panel.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }))
    expect(scroll).toHaveBeenLastCalledWith({ top: 100, behavior: 'smooth' })
    const zoom = new WheelEvent('wheel', { deltaY: 100, ctrlKey: true, cancelable: true })
    // happy-dom's WheelEvent extends UIEvent and ignores modifier keys.
    Object.defineProperty(zoom, 'ctrlKey', { value: true })
    panel.dispatchEvent(zoom)
    expect(zoom.defaultPrevented).toBe(false)
  } finally {
    app.unmount()
    host.remove()
  }
})
