// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { createPinia } from 'pinia'
import { createApp, nextTick } from 'vue'
import App from './App.vue'
import { useReaderStore } from './stores/reader'

vi.mock('./startup', () => ({ startupStylesReady: Promise.resolve() }))

it('restores a moved paragraph at the reading line instead of its previous scroll percentage', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path: 'resume.md', source: '# Intro\n\nAdded\n\nResume here' }], { persist: false })
  await store.setProgress(.1, 'old-id', null, store.currentDocumentId, { snippet: 'Resume here', index: 1, offset: .25 })
  const height = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
  const content = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(2000)
  const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.dataset.regionId === store.currentDocument?.regions[2].id
      ? new DOMRect(0, 800 - (this.closest('.reader-viewport')?.scrollTop ?? 0), 900, 200)
      : new DOMRect(0, 0, 900, 500)
  })
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    // 800 + 25% of 200 - 34% of 500
    await vi.waitFor(() => expect(host.querySelector('.reader-viewport')?.scrollTop).toBe(680))
    expect(store.activeRegionId).toBe(store.currentDocument?.regions[2].id)
  } finally {
    bounds.mockRestore()
    height.mockRestore()
    content.mockRestore()
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('keeps normal reading on native continuous scrolling', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path: 'short.md', source: '# Start\n\n## Checklist\n\n## Final section\n\nLast paragraph.' }], { persist: false })

  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const regions = await vi.waitFor(() => {
      const blocks = host.querySelectorAll<HTMLElement>('.reader-viewport [data-region-id]')
      expect(blocks).toHaveLength(4)
      return [...blocks]
    })
    const viewport = host.querySelector<HTMLElement>('.reader-viewport')!
    regions[0].click()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }))
    expect(store.mode).toBe('normal')
    expect(store.focusedRegionId).toBeNull()
    Object.defineProperties(viewport, { clientHeight: { value: 700 }, scrollHeight: { value: 900 } })
    viewport.getBoundingClientRect = () => new DOMRect(0, 0, 900, 700)
    const regionTops = [150, 370, 640, 750]
    regions.forEach((region, index) => {
      region.getBoundingClientRect = () => new DOMRect(0, regionTops[index] - viewport.scrollTop, 900, 80)
    })

    viewport.scrollTop = 40
    viewport.dispatchEvent(new Event('scroll'))
    await vi.waitFor(() => expect(store.progress[store.currentDocumentId!]?.scrollPercent).toBe(.2))
    expect(store.progress[store.currentDocumentId!]?.anchor?.snippet).toBe('Start')
    expect(host.querySelector('.region-block.active')).toBe(regions[0])

    for (const top of [180, 200]) {
      viewport.scrollTop = top
      viewport.dispatchEvent(new Event('scroll'))
      await new Promise<void>(resolve => window.requestAnimationFrame(() => resolve()))
      expect(host.querySelector('.region-block.active')).toBe(regions[0])
    }
    await vi.waitFor(() => expect(store.progress[store.currentDocumentId!]?.scrollPercent).toBe(1))
    expect(host.querySelector('.region-block.active')).toBe(regions[1])

    const wheel = new WheelEvent('wheel', { deltaY: 900, bubbles: true, cancelable: true })
    viewport.dispatchEvent(wheel)
    expect(wheel.defaultPrevented).toBe(false)
    expect(store.activeRegionId).toBe(regions[1].dataset.regionId)

    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: 900, bubbles: true, cancelable: true }))
    expect(store.activeRegionId).toBe(regions[1].dataset.regionId)
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('updates the mounted regions after a large scroll jump before the next animation frame', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const source = Array.from({ length: 300 }, (_, index) => `## Section ${index}`).join('\n\n')
  await store.addOpenedFiles([{ path: 'long.md', source }], { persist: false })

  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const viewport = await vi.waitFor(() => {
      const element = host.querySelector<HTMLElement>('.reader-viewport')
      expect(element?.querySelector('.regions-stack.virtualized')).not.toBeNull()
      expect(element).toBeTruthy()
      return element!
    })
    const regions = store.currentDocument!.regions
    const mounted = (index: number) => viewport.querySelector(`[data-region-id="${regions[index].id}"]`)
    expect(mounted(0)).not.toBeNull()
    expect(mounted(180)).toBeNull()

    viewport.scrollTop = 12_000
    viewport.dispatchEvent(new Event('scroll'))
    await nextTick()
    expect(mounted(180)).not.toBeNull()
    expect(mounted(0)).toBeNull()
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('resizes the two document columns and keeps the divider when their roles swap', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([
    { path: 'comparison.md', source: '# Comparison' },
    { path: 'primary.md', source: '# Primary' },
  ], { persist: false })

  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const toggle = await vi.waitFor(() => {
      const button = host.querySelector<HTMLButtonElement>('.dual-document-toggle')
      expect(button).not.toBeNull()
      return button!
    })
    expect(host.querySelector('.document-pane-divider')).toBeNull()
    toggle.click()
    const handle = await vi.waitFor(() => {
      const divider = host.querySelector<HTMLElement>('.document-pane-divider')
      expect(divider).not.toBeNull()
      return divider!
    })
    const panes = handle.parentElement!
    Object.defineProperty(panes, 'clientWidth', { value: 1008 })
    Object.defineProperty(handle, 'offsetWidth', { value: 8 })
    handle.setPointerCapture = vi.fn()
    const pointer = (type: string, x: number, pointerId = 1) =>
      handle.dispatchEvent(new PointerEvent(type, { clientX: x, pointerId, isPrimary: true, button: 0, bubbles: true, cancelable: true }))
    const expectWidth = async (width: number) => vi.waitFor(() => {
      expect(handle.getAttribute('aria-valuenow')).toBe(String(width))
      expect(panes.style.getPropertyValue('--document-pane-left-ratio')).toBe(String(width / 100))
    })

    pointer('pointerdown', 504)
    expect(handle.setPointerCapture).toHaveBeenCalledWith(1)
    pointer('pointermove', 654, 2)
    await expectWidth(50)
    pointer('pointermove', 654)
    await expectWidth(65)
    pointer('pointermove', 1000)
    await expectWidth(70)
    pointer('pointercancel', 1000)
    pointer('pointermove', 300)
    await expectWidth(70)

    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }))
    await expectWidth(68)
    host.querySelector<HTMLButtonElement>('.second-document-activate')!.click()
    await vi.waitFor(() => expect(panes.classList.contains('is-primary-on-right')).toBe(true))
    expect(host.querySelector('.document-pane-divider')).toBe(handle)
    await expectWidth(68)

    handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await expectWidth(50)
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('centers the focused block, remembers paper and restores ordinary reading on exit', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path: 'paper.md', source: '# First\n\nReading\n\n## Next' }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelectorAll('.reader-viewport [data-region-id]')).toHaveLength(3))
    const viewport = host.querySelector<HTMLElement>('.reader-viewport')!
    const paragraph = viewport.querySelectorAll<HTMLElement>('[data-region-id]')[1]
    Object.defineProperties(viewport, { clientHeight: { value: 500 }, scrollHeight: { value: 1800 } })
    viewport.getBoundingClientRect = () => new DOMRect(0, 0, 800, 500)
    paragraph.getBoundingClientRect = () => new DOMRect(0, 700 - viewport.scrollTop, 800, 80)
    store.activeRegionId = paragraph.dataset.regionId!
    const key = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key, cancelable: true }))
    key('f')
    await nextTick()
    const page = host.querySelector<HTMLElement>('.reader-page')!
    expect(page.querySelector('.focus-hairline')).not.toBeNull()
    page.querySelector<HTMLButtonElement>('button[data-paper="cream"]')!.click()
    page.querySelector<HTMLInputElement>('.focus-options input')!.click()
    await nextTick()
    await nextTick()
    expect(viewport.scrollTop).toBe(490)
    expect(page.dataset.paper).toBe('cream')
    expect(JSON.parse(localStorage.getItem('moyue:advanced-settings')!)).toMatchObject({ focusCenter: true, focusPaper: 'cream' })
    viewport.dispatchEvent(new Event('scroll'))
    await nextTick()
    expect(page.classList.contains('focus-quiet')).toBe(true)
    page.dispatchEvent(new Event('pointermove'))
    await nextTick()
    expect(page.classList.contains('focus-quiet')).toBe(false)
    key('Escape')
    expect(store.focusedRegionId).toBeNull()
    expect(store.mode).toBe('focus')
    key('Escape')
    await nextTick()
    expect(page.dataset.paper).toBeUndefined()
    expect(page.querySelector('.focus-hairline')).toBeNull()
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('keeps the pending region scroll when a trailing wheel event arrives in the same gesture', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const source = Array.from({ length: 3 }, (_, index) => `## Heading ${index}\n\n${'paragraph text\n\n'.repeat(60)}`).join('\n')
  await store.addOpenedFiles([{ path: 'focus-scroll.md', source }], { persist: false })

  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const regions = await vi.waitFor(() => {
      const blocks = [...host.querySelectorAll<HTMLElement>('.reader-viewport [data-region-id]')]
      expect(blocks.length).toBeGreaterThanOrEqual(3)
      return blocks
    })
    const viewport = host.querySelector<HTMLElement>('.reader-viewport')!
    const target = regions[0]
    const current = regions[1]

    store.activeRegionId = current.dataset.regionId!
    store.setMode('focus')
    await nextTick()
    expect(store.focusedRegionId).toBe(current.dataset.regionId)

    Object.defineProperties(viewport, {
      clientHeight: { value: 400, configurable: true },
      scrollHeight: { value: 3000, configurable: true },
    })
    viewport.getBoundingClientRect = () => new DOMRect(0, 0, 900, 400)
    viewport.scrollTop = 1200
    // The focused block is short relative to the probe, the previous block is long.
    current.getBoundingClientRect = () => new DOMRect(0, 100, 900, 800)
    target.getBoundingClientRect = () => new DOMRect(0, -1000, 900, 800)

    const wheelUp = () => viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }))
    wheelUp()
    wheelUp() // trailing event of the same physical gesture
    await nextTick()
    await nextTick()

    expect(store.focusedRegionId).toBe(target.dataset.regionId)
    expect(viewport.scrollTop).toBeLessThan(1200)
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})
