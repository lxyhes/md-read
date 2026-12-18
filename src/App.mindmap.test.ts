// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { createPinia } from 'pinia'
import { createApp, defineComponent, h, nextTick } from 'vue'
import App from './App.vue'
import { useReaderStore } from './stores/reader'

vi.mock('./startup', () => ({ startupStylesReady: Promise.resolve() }))
vi.mock(import('./components/WebPreviewPanel.vue'), async importOriginal => ({
  ...await importOriginal(),
  default: defineComponent({
    props: { url: String, active: Boolean },
    setup: props => () => props.active ? h('div', { 'data-preview-url': props.url }) : null,
  }),
}))

async function selectLayout(host: HTMLElement, value: 'balanced' | 'clustered' | 'radial' | 'knowledge' | 'modules' | 'matrix') {
  const layout = host.querySelector<HTMLSelectElement>('[aria-label="导图布局"]')!
  layout.value = value
  layout.dispatchEvent(new Event('change', { bubbles: true }))
  await nextTick()
}

it('keeps the same toolbar and document title across all mindmap layouts', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path: 'toolbar.md', source: '# 文档\n\n## 第一章\n\n## 第二章' }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const tab = await vi.waitFor(() => {
      const button = [...host.querySelectorAll('button')].find(el => el.textContent?.trim() === '思维导图')
      expect(button).toBeDefined()
      return button!
    })
    tab.click()
    await nextTick()
    const toolbar = host.querySelector('.reader-mindmap-heading')!
    for (const mode of ['clustered', 'radial', 'balanced', 'knowledge', 'modules', 'matrix'] as const) {
      await selectLayout(host, mode)
      expect(toolbar.querySelector('select')?.value).toBe(mode)
      expect([...toolbar.children].map(el => el.getAttribute('aria-label') || el.querySelector('select')?.getAttribute('aria-label') || el.querySelector('summary, h2')?.textContent))
        .toEqual(['导图布局', ...(mode === 'modules' ? ['收起章节目录'] : []), '画布操作', 'toolbar', '节点编辑'])
    }
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('edits, sorts and deletes Markdown sections from the mindmap', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const source = '# 文档\r\n\r\n## 第一章 00:00\r\n\r\n第一章正文\r\n\r\n## 第二章'
  await store.addOpenedFiles([{ path: 'map-edit.md', source }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)

  const button = (label: string, root: ParentNode = host) =>
    [...root.querySelectorAll<HTMLButtonElement>('button')].find(node => node.textContent?.trim() === label)!
  const node = (path: string) => host.querySelector<HTMLElement>(`[data-mindmap-node="${path}"]`)!
  const waitForSource = (expected: string) => vi.waitFor(() => {
    expect(store.currentDocument?.source).toBe(expected)
    expect(button('新增子节点').disabled).toBe(false)
  })
  const saveName = async (name: string) => {
    const input = await vi.waitFor(() => {
      const field = document.querySelector<HTMLInputElement>('input[aria-label="节点名称"]')
      expect(field).not.toBeNull()
      return field!
    })
    input.value = name
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    button('保存', document).click()
  }

  try {
    await vi.waitFor(() => expect(button('思维导图')).toBeDefined())
    button('思维导图').click()
    await nextTick()
    const layout = host.querySelector<HTMLSelectElement>('[aria-label="导图布局"]')!
    layout.value = 'modules'
    layout.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()
    host.querySelector<HTMLButtonElement>('[aria-label="章节快跳"] button')!.click()
    const summary = await vi.waitFor(() => {
      expect(button('新增子节点').disabled).toBe(false)
      const leaf = host.querySelector<HTMLButtonElement>('.mindmap-modules .tree-summary-leaf')
      expect(leaf).not.toBeNull()
      return leaf!
    })
    summary.click()
    await nextTick()
    expect(host.querySelector('.reader-mindmap-edit-controls')).toBeNull()
    layout.value = 'balanced'
    layout.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()
    expect(button('编辑节点')).toBeUndefined()
    node('0.0').click()
    await nextTick()
    button('改名').click()
    await saveName('重命名章节')
    const renamed = source.replace('第一章 00:00', '重命名章节 00:00')
    await waitForSource(renamed)
    expect(node('0.0').classList.contains('is-mindmap-selected')).toBe(true)

    button('新增子节点').click()
    await saveName('新子章节')
    const withChild = renamed.replace('## 第二章', '### 新子章节\r\n\r\n## 第二章')
    await waitForSource(withChild)
    expect(host.querySelector('.is-mindmap-selected')?.textContent?.trim()).toBe('新子章节')

    const transfer = new DataTransfer()
    const drag = (target: HTMLElement, type: string) => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY: 1 })
      Object.defineProperty(event, 'dataTransfer', { value: transfer })
      return target.dispatchEvent(event)
    }
    expect(node('0.0').getAttribute('draggable')).toBe('true')
    expect(node('0.0').classList.contains('is-mindmap-selected')).toBe(false)
    drag(node('0.0'), 'dragstart')
    expect(drag(node('0.1'), 'dragover')).toBe(false)
    expect(node('0.1').getAttribute('data-mindmap-drop')).toBe('after')
    drag(node('0.1'), 'drop')
    const reordered = '# 文档\r\n\r\n## 第二章\r\n\r\n## 重命名章节 00:00\r\n\r\n第一章正文\r\n\r\n### 新子章节'
    await waitForSource(reordered)
    expect(node('0.1').classList.contains('is-mindmap-selected')).toBe(true)

    button('删除节点').click()
    await vi.waitFor(() => expect(button('确认删除', document)).toBeDefined())
    expect(store.currentDocument?.source).toBe(reordered)
    button('确认删除', document).click()
    await waitForSource('# 文档\r\n\r\n## 第二章\r\n\r\n')
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('pauses a large expand-all while panning and stops mounting when collapsed', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const sections = Array.from({ length: 512 }, (_, index) => `### 节点 ${index}\n\n内容 ${index}`)
  const total = sections.length * 2
  await store.addOpenedFiles([{ path: 'wide.md', source: ['# 文档', '## 章节', ...sections].join('\n\n') }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  let updatedNodes = 0
  app.mixin({
    updated() {
      if (this.$el instanceof HTMLElement && this.$el.matches('.tree-item, .tree-diagram')) updatedNodes += 1
    },
  })
  app.mount(host)

  try {
    const tab = await vi.waitFor(() => {
      const button = [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === '思维导图')
      expect(button).toBeDefined()
      return button!
    })
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })
    tab.click()
    await nextTick()
    const layout = host.querySelector<HTMLSelectElement>('[aria-label="导图布局"]')!
    layout.value = 'balanced'
    layout.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()
    vi.advanceTimersToNextFrame()
    await nextTick()

    const chapter = host.querySelector('[data-mindmap-node="0.0"]')!
    const toggle = chapter.parentElement!.querySelector<HTMLButtonElement>('.tree-expand-all')!
    const count = () => chapter.closest('.tree-item')!.querySelectorAll('[data-mindmap-node]').length - 1
    const start = performance.now()
    toggle.click()
    await nextTick()
    const firstCount = count()
    expect(firstCount, `initial mount took ${Math.round(performance.now() - start)} ms`).toBeLessThanOrEqual(12)
    expect(firstCount).toBeGreaterThan(0)
    expect(toggle.classList.contains('is-expanded')).toBe(true)

    const viewport = host.querySelector<HTMLElement>('.reader-mindmap-scroll')!
    viewport.setPointerCapture = vi.fn()
    const pointer = (type: string, clientY: number, buttons: number) =>
      viewport.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 1, buttons, clientY,
      }))
    pointer('pointerdown', 100, 1)
    expect(viewport.hasAttribute('data-mindmap-panning')).toBe(true)
    const scroll = vi.spyOn(viewport, 'scrollBy')
    pointer('pointermove', 80, 1)
    vi.advanceTimersToNextFrame()
    await nextTick()
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ left: 0, top: 20, behavior: 'instant' })
    expect(count()).toBe(firstCount)
    vi.advanceTimersToNextFrame()
    await nextTick()
    expect(count()).toBe(firstCount)
    pointer('pointerup', 80, 0)
    // The release click is consumed before the next branch control press.
    viewport.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))

    vi.advanceTimersToNextFrame()
    await nextTick()
    expect(count()).toBeGreaterThan(firstCount)
    expect(count() - firstCount).toBeLessThanOrEqual(12)
    toggle.click()
    await nextTick()
    vi.advanceTimersToNextFrame()
    await nextTick()
    expect(count()).toBe(0)

    toggle.click()
    await nextTick()
    const search = host.querySelector<HTMLInputElement>('input[aria-label="搜索节点"]')!
    search.value = '内容 511'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await nextTick()
    expect(host.querySelector('.is-mindmap-selected')?.getAttribute('data-mindmap-node')).toBe('0.0.511.0')

    for (let frame = 0; frame < Math.ceil(total / 12) + 2 && count() < total; frame += 1) {
      const before = count()
      vi.advanceTimersToNextFrame()
      await nextTick()
      expect(count() - before).toBeLessThanOrEqual(12)
    }
    expect(count()).toBe(total)

    updatedNodes = 0
    host.querySelector<HTMLButtonElement>('[data-mindmap-node="0.0.0"]')!.click()
    await nextTick()
    expect(host.querySelector('.is-mindmap-selected')?.getAttribute('data-mindmap-node')).toBe('0.0.0')
    expect(updatedNodes).toBeGreaterThan(0)
    expect(updatedNodes).toBeLessThanOrEqual(8)
  } finally {
    app.unmount()
    vi.useRealTimers()
    host.remove()
    localStorage.clear()
  }
}, 20000)

it.each([
  ['思维导图', '.reader-mindmap-scroll', '.tree-root', 'pointerup'],
  ['并排', '.reader-split-mindmap-scroll', '.tree-root', 'pointercancel'],
  ['并排', '.reader-split-mindmap-scroll', '.tree-diagram', 'lostpointercapture'],
])('pans the %s canvas from %s %s until %s', async (mode, selector, originSelector, endEvent) => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path: 'map.md', source: '# 文档\n\n## 知识点\n\n### 模型\n\n#### 细节' }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)

  try {
    const tab = await vi.waitFor(() => {
      const button = [...host.querySelectorAll<HTMLButtonElement>('.reader-display-switch button')]
        .find(item => item.textContent?.trim() === mode)
      expect(button).toBeDefined()
      return button!
    })
    tab.click()
    await nextTick()
    await selectLayout(host, 'balanced')
    const viewport = host.querySelector<HTMLElement>(selector)!
    const capture = vi.fn()
    viewport.setPointerCapture = capture
    const scroll = vi.spyOn(viewport, 'scrollBy')
    viewport.hasPointerCapture = vi.fn(() => false)
    const pointer = (target: Element, type: string, clientX: number, clientY: number, options: PointerEventInit = {}) =>
      target.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 1, buttons: 1, clientX, clientY, ...options,
      }))
    const click = (target: Element, options: MouseEventInit = {}) =>
      target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, ...options }))

    const node = viewport.querySelector<HTMLButtonElement>('.tree-root')!
    const expand = viewport.querySelector<HTMLButtonElement>('.tree-expand-step')!
    pointer(expand, 'pointerdown', 100, 100)
    pointer(viewport, 'pointerdown', 100, 100, { pointerId: 2, pointerType: 'touch' })
    expect(capture).not.toHaveBeenCalled()

    expect(pointer(node, 'pointerdown', 100, 100)).toBe(true)
    pointer(node, 'pointermove', 113, 108)
    expect(capture).not.toHaveBeenCalled()
    expect(scroll).not.toHaveBeenCalled()
    expect(viewport.hasAttribute('data-mindmap-panning')).toBe(false)
    pointer(node, 'pointerup', 113, 108)
    expect(click(node)).toBe(true)
    await nextTick()
    expect(node.classList.contains('is-mindmap-selected')).toBe(true)

    const nextNode = viewport.querySelector<HTMLElement>('[data-mindmap-node="0.0"]')!
    pointer(nextNode, 'pointerdown', 85, 75)
    pointer(nextNode, 'pointerup', 85, 75)
    expect(click(nextNode)).toBe(true)
    await nextTick()
    expect(viewport.querySelector('.is-mindmap-selected')).toBe(nextNode)

    const branch = nextNode.parentElement!
    const branchStep = branch.querySelector<HTMLButtonElement>('.tree-expand-step')!
    const branchAll = branch.querySelector<HTMLButtonElement>('.tree-expand-all')!
    // The previous press can be interrupted before its release reaches the canvas.
    pointer(node, 'pointerdown', 100, 100, { shiftKey: true })
    pointer(branchStep, 'pointerdown', 140, 140)
    pointer(branchStep, 'pointerup', 140, 140)
    expect(click(branchStep)).toBe(true)
    await nextTick()
    expect(branchStep.getAttribute('aria-expanded')).toBe('true')
    expect(viewport.querySelector('[data-mindmap-node="0.0.0"]')).not.toBeNull()
    expect(viewport.querySelector('[data-mindmap-node="0.0.0.0"]')).toBeNull()

    const icon = branchAll.querySelector('svg')!
    pointer(node, 'pointerdown', 100, 100, { shiftKey: true })
    pointer(icon, 'pointerdown', 160, 140)
    pointer(icon, 'pointerup', 160, 140)
    expect(click(icon)).toBe(true)
    await nextTick()
    expect(branchAll.classList.contains('is-expanded')).toBe(true)
    expect(viewport.querySelector('[data-mindmap-node="0.0.0.0"]')).not.toBeNull()
    scroll.mockClear()
    capture.mockClear()
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] })

    const origin = viewport.querySelector(originSelector)!
    expect(pointer(origin, 'pointerdown', 100, 100, { shiftKey: origin === node })).toBe(false)
    expect(capture).toHaveBeenCalledWith(1)
    expect(viewport.hasAttribute('data-mindmap-panning')).toBe(true)
    pointer(viewport, 'pointermove', 15, 25, { pointerId: 2 })
    expect(scroll).not.toHaveBeenCalled()
    pointer(viewport, 'pointermove', 70, 55)
    pointer(viewport, 'pointermove', 77, 66)
    expect(scroll).not.toHaveBeenCalled()
    vi.advanceTimersToNextFrame()
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ left: 23, top: 34, behavior: 'instant' })
    pointer(viewport, 'pointermove', 80, 70)
    pointer(viewport, endEvent, 80, 70)
    expect(scroll).toHaveBeenLastCalledWith({ left: -3, top: -4, behavior: 'instant' })
    vi.advanceTimersToNextFrame()
    expect(viewport.hasAttribute('data-mindmap-panning')).toBe(false)
    pointer(viewport, 'pointermove', 15, 25)
    expect(scroll).toHaveBeenCalledTimes(2)

    const expanded = expand.getAttribute('aria-expanded')
    expect(click(expand, { detail: 0, clientX: 80, clientY: 70 })).toBe(false)
    await nextTick()
    expect(expand.getAttribute('aria-expanded')).toBe(expanded)
    pointer(expand, 'pointerdown', 80, 70)
    pointer(expand, 'pointerup', 80, 70)
    expect(click(expand)).toBe(true)
    await nextTick()
    expect(expand.getAttribute('aria-expanded')).not.toBe(expanded)

    pointer(node, 'pointerdown', 100, 100, { shiftKey: true })
    pointer(viewport, 'pointermove', 15, 25, { buttons: 0 })
    expect(viewport.hasAttribute('data-mindmap-panning')).toBe(false)
    expect(scroll).toHaveBeenCalledTimes(2)

    pointer(node, 'pointerdown', 100, 100, { shiftKey: true })
    pointer(document.body, 'pointerup', 150, 120)
    expect(viewport.hasAttribute('data-mindmap-panning')).toBe(false)
    expect(click(expand, { detail: 0 })).toBe(true)
    await nextTick()
    const keyboardExpansion = expand.getAttribute('aria-expanded')
    expect(click(expand, { detail: 0, clientX: 150, clientY: 120 })).toBe(false)
    await nextTick()
    expect(expand.getAttribute('aria-expanded')).toBe(keyboardExpansion)
  } finally {
    app.unmount()
    vi.useRealTimers()
    host.remove()
    localStorage.clear()
  }
})

it.each([
  ['思维导图', '.reader-mindmap-scroll'],
  ['并排', '.reader-split-mindmap-scroll'],
])('keeps the branch control in place when expanding and collapsing in %s', async (mode, selector) => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path: 'map.md', source: '# 文档\n\n## 右侧\n\n## 左侧' }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)

  try {
    const tab = await vi.waitFor(() => {
      const button = [...host.querySelectorAll<HTMLButtonElement>('.reader-display-switch button')]
        .find(item => item.textContent?.trim() === mode)
      expect(button).toBeDefined()
      return button!
    })
    tab.click()
    await nextTick()
    await selectLayout(host, 'balanced')

    const canvas = host.querySelector<HTMLElement>(selector)!
    const toggle = canvas.querySelector<HTMLButtonElement>('.tree-root-row > .tree-expand-step')!
    const scroll = vi.spyOn(canvas, 'scrollBy')
    // Balanced layouts recenter the root, not the toggle at its edge.
    const root = canvas.querySelector<HTMLElement>('.tree-root')!
    Object.defineProperties(canvas, { clientWidth: { value: 800 }, clientHeight: { value: 600 } })
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600))
    vi.spyOn(root, 'getBoundingClientRect').mockImplementation(() =>
      toggle.getAttribute('aria-expanded') === 'true' ? new DOMRect(650, 350, 100, 40) : new DOMRect(50, 210, 100, 40),
    )

    toggle.click()
    await nextTick()
    expect(scroll).toHaveBeenLastCalledWith({ left: -300, top: -70, behavior: 'instant' })

    toggle.click()
    await nextTick()
    expect(scroll).toHaveBeenLastCalledWith({ left: 300, top: 70, behavior: 'instant' })
    expect(scroll).toHaveBeenCalledTimes(2)
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('keeps document tabs and view controls usable when switching documents in the mind map', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([
    { path: 'plain.md', source: '没有章节的正文。' },
    { path: 'outline.md', source: '# 大纲\n\n这是文档的导读。\n\n## 章节\n\n章节内容。' },
    { path: 'flow.md', source: '# 流程\n\n## 流程章节\n\n```mermaid\nflowchart LR\nA --> B\n```' },
  ], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  const mode = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('.reader-display-switch button')]
    .find(button => button.textContent?.trim() === label)!
  const tab = (path: string) => Array.from(host.querySelectorAll<HTMLElement>('.reader-tab'))
    .find(button => button.title.endsWith(`\n${path}`))!

  const width = vi.spyOn(window, 'innerWidth', 'get')
  try {
    await vi.waitFor(() => expect(mode('思维导图')).toBeDefined())
    mode('思维导图').click()
    await nextTick()
    expect(host.querySelector('.reader-mindmap-flows')?.textContent).toContain('播放数据流')

    host.querySelector<HTMLButtonElement>('[aria-label="阅读空间"]')!.click()
    await nextTick()
    expect(host.querySelector('.library-recent-open')).not.toBeNull()
    expect(host.querySelector('.reader-mindmap-heading')).toBeNull()
    host.querySelector<HTMLButtonElement>('[aria-label="当前阅读"]')!.click()
    await nextTick()
    expect(host.querySelector('.reader-mindmap-flows')?.textContent).toContain('播放数据流')

    tab('plain.md').click()
    await vi.waitFor(() => expect(tab('plain.md')?.getAttribute('aria-selected')).toBe('true'))
    expect(host.querySelector('.reader-mindmap-empty')).not.toBeNull()
    expect(host.querySelector('.reader-mindmap-flows')).toBeNull()

    tab('outline.md').click()
    await vi.waitFor(() => expect(tab('outline.md')?.getAttribute('aria-selected')).toBe('true'))
    await selectLayout(host, 'balanced')
    await vi.waitFor(() => expect(host.querySelector('.tree-root')?.textContent).toContain('大纲'))
    const intro = host.querySelector<HTMLButtonElement>('.tree-root-intro .tree-summary-leaf')!
    expect(intro.dataset.mindmapNode).toBe('0.0')
    expect(host.querySelector('.tree-root-children .tree-branch-label')?.getAttribute('data-mindmap-node')).toBe('0.1')
    const canvas = host.querySelector<HTMLElement>('.reader-mindmap-scroll')!
    const canvasLeft = 260
    width.mockReturnValue(1440)
    let canvasRight = window.innerWidth - 48
    vi.spyOn(canvas, 'getBoundingClientRect').mockImplementation(() =>
      new DOMRect(canvasLeft, 80, canvasRight - canvasLeft, 440),
    )
    const introBounds = vi.spyOn(intro, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(canvasLeft + 12, 100, 100, 40))
    intro.click()
    await nextTick()
    expect(intro.closest('.tree-root-intro')?.classList.contains('is-intro-selected')).toBe(true)
    const summaryPopover = document.querySelector<HTMLElement>('.tree-summary-popover')!
    expect(summaryPopover.textContent).toContain('这是文档的导读。')
    expect(summaryPopover.style.getPropertyValue('--summary-left')).toBe(`${canvasLeft + 122}px`)

    summaryPopover.querySelector<HTMLButtonElement>('[aria-label="关闭全文"]')!.click()
    await nextTick()
    introBounds.mockReturnValue(new DOMRect(canvasRight - 103, 100, 100, 40))
    intro.click()
    await nextTick()
    const rightPopover = document.querySelector<HTMLElement>('.tree-summary-popover')!
    expect(rightPopover.style.getPropertyValue('--summary-left')).toBe(`${canvasRight - 103 - 10 - 720}px`)

    canvasRight = canvasLeft + 420
    introBounds.mockReturnValue(new DOMRect(canvasRight - 103, 100, 100, 40))
    window.dispatchEvent(new Event('resize'))
    expect(rightPopover.style.getPropertyValue('--summary-left')).toBe(`${canvasLeft + 8}px`)
    expect(rightPopover.style.getPropertyValue('--summary-width')).toBe('404px')

    const layout = host.querySelector<HTMLSelectElement>('[aria-label="导图布局"]')!
    layout.value = 'modules'
    layout.dispatchEvent(new Event('change', { bubbles: true }))
    await vi.waitFor(() => expect(host.querySelector('.mindmap-modules')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('[aria-label="章节快跳"] button')!.click()
    const moduleSummary = await vi.waitFor(() => {
      const summary = host.querySelector<HTMLButtonElement>('.mindmap-modules .tree-summary-leaf')
      expect(summary).not.toBeNull()
      return summary!
    })
    const nodeToolbar = host.querySelector('[aria-label="节点编辑"]')!
    expect(nodeToolbar.querySelector('.reader-mindmap-edit-target')?.textContent).toBe('章节')
    canvasRight = window.innerWidth - 48
    const moduleBounds = vi.spyOn(moduleSummary, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(canvasRight - 103, 100, 100, 40))
    moduleSummary.click()
    await nextTick()
    expect(nodeToolbar.querySelector('.reader-mindmap-edit-controls')).toBeNull()
    const modulePopover = document.querySelector<HTMLElement>('.tree-summary-popover')!
    expect(modulePopover.style.getPropertyValue('--summary-left')).toBe(`${canvasRight - 103 - 10 - 420}px`)
    expect(modulePopover.style.getPropertyValue('--summary-width')).toBe('420px')

    moduleBounds.mockReturnValue(new DOMRect(canvasLeft + 12, 100, 100, 40))
    canvas.dispatchEvent(new Event('scroll'))
    expect(modulePopover.style.getPropertyValue('--summary-left')).toBe(`${canvasLeft + 122}px`)
    expect(modulePopover.style.getPropertyValue('--summary-width')).toBe('420px')

    canvasRight = canvasLeft + 300
    canvas.dispatchEvent(new Event('scroll'))
    expect(modulePopover.style.getPropertyValue('--summary-width')).toBe('284px')
    expect(modulePopover.style.getPropertyValue('--summary-top')).toBe('150px')

    mode('Markdown').click()
    await nextTick()
    expect(mode('Markdown').getAttribute('aria-selected')).toBe('true')
    expect(host.querySelector('.reader-markdown')?.textContent).toContain('章节内容。')
  } finally {
    width.mockRestore()
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it.each(['思维导图', '并排'])('opens the shared image viewer from %s', async (tab) => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const url = 'blob:https://moyue.example/preview'
  await store.addOpenedFiles([{
    path: 'notes/design.md',
    source: '# Design\n\n## Reference\n\n![Preview](./images/example.png)',
    assets: { 'notes/images/example.png': url },
  }], { persist: false })

  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const viewButton = await vi.waitFor(() => {
      const button = [...host.querySelectorAll<HTMLButtonElement>('.reader-display-switch button')]
        .find(button => button.textContent?.trim() === tab)
      expect(button).toBeDefined()
      return button!
    })
    viewButton.click()
    await nextTick()
    if (tab === '思维导图') await selectLayout(host, 'balanced')
    if (tab === '思维导图') {
      const canvas = host.querySelector('.reader-mindmap-scroll')!
      const motion = [...host.querySelectorAll<HTMLButtonElement>('.reader-mindmap-options [aria-pressed]')]
        .find(button => button.textContent?.trim() === '路径淡入')!
      expect(canvas).toBe(host.querySelector('.reader-viewport'))
      expect(canvas.classList.contains('has-mindmap-path-motion')).toBe(true)
      expect(motion.getAttribute('aria-pressed')).toBe('true')
      motion.click()
      await nextTick()
      expect(canvas.classList.contains('has-mindmap-path-motion')).toBe(false)
      expect(motion.getAttribute('aria-pressed')).toBe('false')
    }
    host.querySelector<HTMLButtonElement>('.tree-node-row > .tree-expand-step')!.click()
    await nextTick()
    host.querySelector<HTMLElement>('.tree-summary-leaf')!.click()
    await nextTick()
    const previewButton = document.querySelector<HTMLButtonElement>('.tree-summary-markdown button[aria-label="放大查看 Preview"]')!
    expect(previewButton).not.toBeNull()
    previewButton.querySelector('img')!.click()
    await nextTick()

    const image = document.querySelector<HTMLImageElement>('.viewer-overlay .image-viewer img')!
    expect(image?.getAttribute('src')).toBe(url)
    expect(image?.getAttribute('alt')).toBe('Preview')
    expect(document.querySelector('.tree-summary-popover')).toBeNull()

    const stage = document.querySelector<HTMLElement>('.viewer-overlay .viewer-stage')!
    Object.defineProperties(stage, { clientWidth: { value: 800 }, clientHeight: { value: 600 } })
    stage.style.padding = '20px'
    Object.defineProperties(image, { naturalWidth: { value: 1200 }, naturalHeight: { value: 12000 } })
    image.dispatchEvent(new Event('load'))
    await nextTick()
    const zoom = document.querySelector('.viewer-zoom-value')!
    expect(zoom.textContent).toBe('63%')

    const fit = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('.viewer-fit-button')]
      .find(button => button.textContent?.trim() === label)!.click()
    fit('看全图')
    await nextTick()
    expect(zoom.textContent).toBe('4%')
    stage.dispatchEvent(new WheelEvent('wheel', { deltaY: -1 }))
    await nextTick()
    expect(zoom.textContent).toBe('5%')
    fit('适应宽度')
    await nextTick()
    expect(zoom.textContent).toBe('63%')

    stage.scrollTop = 300
    vi.spyOn(image, 'getBoundingClientRect').mockImplementation(() => new DOMRect(
      20, 20 - stage.scrollTop, Number.parseFloat(image.style.width), Number.parseFloat(image.style.height),
    ))
    const imagePoint = () => (200 - image.getBoundingClientRect().top) / image.getBoundingClientRect().height
    const beforeZoom = imagePoint()
    const wheel = new MouseEvent('wheel', { clientX: 150, clientY: 200 })
    Object.defineProperty(wheel, 'deltaY', { value: -1 })
    stage.dispatchEvent(wheel)
    await vi.waitFor(() => expect(imagePoint()).toBeCloseTo(beforeZoom, 5))
    expect(zoom.textContent).toBe('69%')

    document.querySelector<HTMLButtonElement>('.viewer-overlay button[aria-label="关闭查看器"]')!.click()
    await nextTick()
    expect(document.querySelector('.viewer-overlay')).toBeNull()
    expect(host.querySelector('.tree-summary-leaf')).not.toBeNull()
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it.each(['思维导图', '并排'])('opens links from a full-text node in the built-in browser in %s mode', async mode => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{
    path: 'notes/links.md',
    source: '# 链接测试\n\n## [课程](https://course.example/)\n\n[课程资料](https://resources.example/)\n\nhttps://files.example/',
  }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const tab = await vi.waitFor(() => {
      const button = [...host.querySelectorAll<HTMLButtonElement>('.reader-display-switch button')]
        .find(button => button.textContent?.trim() === mode)
      expect(button).toBeDefined()
      return button!
    })
    tab.click()
    await nextTick()
    host.querySelector<HTMLAnchorElement>('.reader-mindmap a[href="https://course.example/"]')!.click()
    await nextTick()
    const activeWebTab = () => host.querySelector('.web-tab-title[aria-pressed="true"]')?.textContent
    expect(activeWebTab()).toBe('course.example')
    host.querySelector<HTMLButtonElement>('.tree-node-row > .tree-expand-step')!.click()
    await nextTick()
    const summary = host.querySelector<HTMLButtonElement>('.tree-summary-leaf')!
    summary.click()
    await nextTick()
    for (const hostname of ['resources.example', 'files.example']) {
      const link = document.querySelector<HTMLAnchorElement>(`.tree-summary-markdown a[href="https://${hostname}/"]`)!
      expect(link).not.toBeNull()
      expect(link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))).toBe(false)
      await nextTick()
      expect(activeWebTab()).toBe(hostname)
      expect(host.querySelector('[data-preview-url]')?.getAttribute('data-preview-url')).toBe(`https://${hostname}/`)
    }
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('shows a lead image in the split map before opening any node and can jump to its source', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const leadUrl = 'blob:https://moyue.example/lead'
  await store.addOpenedFiles([{
    path: 'notes/process.md',
    source: '# 流程说明\n\n从导入到导出。\n\n![流程概览](images/lead.png)\n\n## 第一步\n\n![章节配图](images/detail.png)',
    assets: { 'notes/images/lead.png': leadUrl, 'notes/images/detail.png': 'blob:https://moyue.example/detail' },
  }], { persist: false })
  const imageRegion = store.currentDocument!.regions.find(region => region.type === 'image')!
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const split = await vi.waitFor(() => {
      const button = host.querySelector<HTMLButtonElement>('[aria-keyshortcuts="Control+Alt+M Meta+Alt+M"]')
      expect(button).not.toBeNull()
      return button!
    })
    split.click()
    await nextTick()
    await selectLayout(host, 'balanced')
    const intro = host.querySelector('.reader-split-mindmap-scroll .tree-root-intro')!
    expect(intro.querySelector('img[alt="流程概览"]')?.getAttribute('src')).toBe(leadUrl)
    expect(intro.querySelector('img[alt="章节配图"]')).toBeNull()
    const viewport = host.querySelector<HTMLElement>('.reader-viewport')!
    const scroll = vi.spyOn(viewport, 'scrollTo')
    intro.querySelector<HTMLButtonElement>('button[aria-label="定位原图"]')!.click()
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }))
    intro.querySelector<HTMLButtonElement>('button[aria-label="放大查看 流程概览"]')!.click()
    await nextTick()
    expect(document.querySelector('.viewer-overlay .image-viewer img')?.getAttribute('src')).toBe(leadUrl)
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('groups timed chapters and reads across clusters in source order', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const source = '## 一、开场和设备调试　00:00\n\n### 设备清单\n\n## 二、课程安排 [00:52](https://example.test/video?t=52)\n\n## 三、当天目标 01:16\n\n## 四、现场诊断 04:25\n\n## 五、副业公式 05:51\n\n## 六、验证方法 08:01'
  await store.addOpenedFiles([{ path: 'course.md', source }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const button = (label: string) => [...host.querySelectorAll('button')].find(node => node.textContent?.trim() === label)!
    await vi.waitFor(() => expect(button('思维导图')).toBeDefined())
    button('思维导图').click()
    await nextTick()
    await selectLayout(host, 'clustered')

    const tree = host.querySelector('.tree-diagram.is-clustered')!
    expect(tree.querySelector('.tree-root')?.textContent?.trim()).toBe('course')
    const clusters = [...tree.querySelectorAll('.tree-chapter-cluster')]
    expect(clusters.map(group => group.querySelectorAll(':scope > .tree-item').length)).toEqual([2, 2, 2])
    expect(clusters.map(group => group.querySelector('.tree-cluster-time')?.textContent)).toEqual(['00:00–00:52', '01:16–04:25', '05:51–08:01'])
    const chapters = [...tree.querySelectorAll<HTMLElement>('.tree-root-children > .tree-item [data-mindmap-node]')]
    expect(chapters.map(node => node.textContent?.trim())).toEqual(['一、开场和设备调试', '二、课程安排', '三、当天目标', '四、现场诊断', '五、副业公式', '六、验证方法'])
    expect(tree.querySelector('.tree-timestamp')?.textContent).toBe('00:00')
    const link = tree.querySelector('.tree-timestamp-link')
    expect(link?.textContent).toBe('00:52')
    expect(link?.getAttribute('href')).toBe('https://example.test/video?t=52')
    expect(tree.querySelector('.tree-connection-canvas')).toBeNull()
    chapters[0].parentElement!.querySelector<HTMLButtonElement>('.tree-expand-step')!.click()
    await nextTick()
    expect(tree.querySelector('[data-mindmap-node="0.0.0"]')?.textContent).toContain('设备清单')

    chapters[1].click()
    await nextTick()
    host.querySelector<HTMLButtonElement>('[aria-label="下一章"]')!.click()
    await nextTick()
    expect(clusters[1].querySelector('.is-mindmap-selected')?.getAttribute('data-mindmap-node')).toBe('0.2')

    const layout = host.querySelector<HTMLSelectElement>('[aria-label="导图布局"]')!
    layout.value = 'balanced'
    layout.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()
    expect(tree.classList.contains('is-balanced')).toBe(true)
    expect(tree.querySelector('.tree-branches-left [data-mindmap-node="0.1"]')).not.toBeNull()
    await vi.waitFor(() => expect(tree.querySelector('[data-mindmap-node="0.0.0"]')).not.toBeNull())
    expect(store.currentDocument?.source).toBe(source)
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('selects the radial layout and follows the next chapter onto another page', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const source = ['# 文档', ...Array.from({ length: 8 }, (_, index) => `## 章节 ${index + 1}`)].join('\n\n')
  await store.addOpenedFiles([{ path: 'radial.md', source }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const tab = await vi.waitFor(() => {
      const button = [...host.querySelectorAll<HTMLButtonElement>('.reader-display-switch button')]
        .find(item => item.textContent?.trim() === '思维导图')
      expect(button).toBeDefined()
      return button!
    })
    tab.click()
    await nextTick()
    const layout = host.querySelector<HTMLSelectElement>('[aria-label="导图布局"]')!
    expect([...layout.options].map(option => option.textContent)).toEqual(['主题簇地图', '放射总览', '左右布局', '知识关系图（试用）', '模块聚合', '矩阵'])
    layout.value = 'radial'
    layout.dispatchEvent(new Event('change', { bubbles: true }))
    const pageNodes = () => [...host.querySelectorAll<HTMLElement>('.is-radial [data-radial-slot] [data-mindmap-node]')]
    await vi.waitFor(() => expect(pageNodes().map(node => node.dataset.mindmapNode)).toEqual(['0.0', '0.1', '0.2', '0.3', '0.4', '0.5']))
    await vi.waitFor(() => expect(host.querySelectorAll('.tree-radial-connections path')).toHaveLength(6))
    pageNodes()[5].click()
    await nextTick()
    host.querySelector<HTMLButtonElement>('[aria-label="下一章"]')!.click()
    await vi.waitFor(() => expect(pageNodes().map(node => node.dataset.mindmapNode)).toEqual(['0.6', '0.7']))
    expect(host.querySelector('.tree-radial-pages > [aria-live]')?.textContent?.trim()).toBe('2 / 2')
    expect(host.querySelector('.is-mindmap-selected')?.getAttribute('data-mindmap-node')).toBe('0.6')
    host.querySelector<HTMLButtonElement>('[aria-label="上一页分支"]')!.click()
    await vi.waitFor(() => expect(pageNodes()).toHaveLength(6))
    expect(store.currentDocument?.source).toBe(source)
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('opens a concept relation and reveals its source from the knowledge map', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const source = '# 工作方法\n\n## 验证流程：用户访谈 → 小范围试做\n\n在用户访谈里核对真实需求，再安排小范围试做。'
  await store.addOpenedFiles([{ path: 'knowledge.md', source }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const tab = await vi.waitFor(() => {
      const button = [...host.querySelectorAll<HTMLButtonElement>('.reader-display-switch button')]
        .find(item => item.textContent?.trim() === '思维导图')
      expect(button).toBeDefined()
      return button!
    })
    tab.click()
    await nextTick()
    const layout = host.querySelector<HTMLSelectElement>('[aria-label="导图布局"]')!
    layout.value = 'knowledge'
    layout.dispatchEvent(new Event('change', { bubbles: true }))
    await nextTick()
    expect(host.querySelector('[aria-label="下一章"]')).toBeNull()
    host.querySelector<HTMLButtonElement>('[data-knowledge-concept="用户访谈"]')!.click()
    await nextTick()
    const detail = host.querySelector('.knowledge-map-detail')!
    const relation = [...detail.querySelectorAll('li button')].find(button => button.textContent?.includes('指向')) as HTMLButtonElement
    expect(relation).toBeDefined()
    relation.click()
    await nextTick()
    expect(detail.querySelector('blockquote')?.textContent).toContain('用户访谈 → 小范围试做')
    detail.querySelector<HTMLButtonElement>('.knowledge-map-evidence button')!.click()
    await vi.waitFor(() => {
      expect(host.querySelector('.reader-display-split .knowledge-map')).not.toBeNull()
      expect(store.activeHeadingId).toBe(store.currentDocument!.headings[1].id)
      expect(host.querySelector('.reader-display-split .knowledge-map-evidence blockquote')?.textContent).toContain('用户访谈 → 小范围试做')
    })
    expect(store.currentDocument?.source).toBe(source)
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('keeps the cluster overview compact and reveals a later chapter when reading forward', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const source = ['# 课程', ...Array.from({ length: 18 }, (_, index) => `## 章节 ${index + 1} 00:${String(index).padStart(2, '0')}`)].join('\n\n')
  await store.addOpenedFiles([{ path: 'long-course.md', source }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const tab = await vi.waitFor(() => {
      const button = [...host.querySelectorAll<HTMLButtonElement>('.reader-display-switch button')]
        .find(item => item.textContent?.trim() === '思维导图')
      expect(button).toBeDefined()
      return button!
    })
    tab.click()
    await nextTick()
    await selectLayout(host, 'clustered')
    const clusters = [...host.querySelectorAll('.tree-chapter-cluster')]
    const count = (index: number) => clusters[index].querySelectorAll(':scope > .tree-item').length
    expect(clusters.map((_, index) => count(index))).toEqual([3, 3, 3])
    clusters[0].querySelector<HTMLButtonElement>('[data-mindmap-node="0.2"]')!.click()
    await nextTick()
    host.querySelector<HTMLButtonElement>('[aria-label="下一章"]')!.click()
    await nextTick()
    expect(clusters[0].querySelector('.is-mindmap-selected')?.getAttribute('data-mindmap-node')).toBe('0.3')
    await vi.waitFor(() => expect(count(0)).toBe(6))

    const more = clusters[1].querySelector<HTMLButtonElement>('.tree-cluster-more button')!
    more.click()
    await vi.waitFor(() => expect(count(1)).toBe(6))
    expect(count(2)).toBe(3)
    more.click()
    await nextTick()
    expect(count(1)).toBe(3)
    expect(count(0)).toBe(6)
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('opens a large document by module, jumps globally, and links the source view on demand', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const source = ['# 大文档', ...Array.from({ length: 86 }, (_, index) =>
    `## 主题 ${index + 1}${index === 70 ? '\n\n第 71 章的对照正文。' : index === 71 ? '\n\n第 72 章的正文示例。\n\n- 第一条笔记\n- 第二条笔记' : ''}`)].join('\n\n')
  await store.addOpenedFiles([{ path: 'large-map.md', source }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find(node => node.textContent?.trim() === label)!
    const onCanvas = () => [...host.querySelectorAll('[data-mindmap-node]')].filter(node => node.getAttribute('data-mindmap-node') !== '0')
    const currentNode = () => host.querySelector('.is-mindmap-selected')?.getAttribute('data-mindmap-node')
    await vi.waitFor(() => expect(button('思维导图')).toBeDefined())
    button('思维导图').click()
    await vi.waitFor(() => expect(onCanvas()).toHaveLength(7))
    expect(host.querySelectorAll('[aria-label="章节快跳"] button')).toHaveLength(18)
    expect(host.querySelector<HTMLSelectElement>('[aria-label="导图布局"]')?.value).toBe('modules')
    const layout = host.querySelector<HTMLSelectElement>('[aria-label="导图布局"]')!
    const setLayout = (value: string) => {
      layout.value = value
      layout.dispatchEvent(new Event('change', { bubbles: true }))
    }
    const toggle = host.querySelector<HTMLButtonElement>('[aria-label="收起章节目录"]')!
    const chapterIndex = host.querySelector<HTMLElement>('.mindmap-modules-index')!
    toggle.click()
    await nextTick()
    expect(chapterIndex.style.display).toBe('none')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    toggle.click()
    await nextTick()
    expect(chapterIndex.style.display).not.toBe('none')
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(host.querySelector('.reader-mindmap-canvas-actions')?.textContent).not.toContain('双向联动')
    expect(host.querySelectorAll('[aria-label="模块和章节范围"] button')).toHaveLength(5)

    host.querySelector<HTMLButtonElement>('[aria-label="切换章节分段"] [aria-label="定位第 37–54 章"]')!.click()
    await vi.waitFor(() => expect(currentNode()).toBe('0.36'))
    const search = host.querySelector<HTMLInputElement>('.mindmap-modules-index input')!
    const canvas = host.querySelector<HTMLElement>('.reader-mindmap-scroll')!
    const capture = vi.fn()
    canvas.setPointerCapture = capture
    const pressSearch = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 1 })
    expect(search.dispatchEvent(pressSearch)).toBe(true)
    expect(capture).not.toHaveBeenCalled()
    search.value = '主题 77'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    const match = host.querySelector<HTMLButtonElement>('[aria-label="章节快跳"] button')!
    expect(match.textContent?.trim()).toBe('主题 77')
    match.click()
    await vi.waitFor(() => expect(currentNode()).toBe('0.76'))
    expect(host.querySelector('.mindmap-modules-footer nav [aria-current]')?.textContent).toContain('73–86')
    setLayout('matrix')
    await vi.waitFor(() => expect(onCanvas()).toHaveLength(14))
    expect(host.querySelector('.tree-diagram.is-module-matrix')).not.toBeNull()
    expect(host.querySelector('[aria-label="章节快跳"]')).toBeNull()
    const chapterPicker = host.querySelector<HTMLElement>('summary[aria-label="选择章节"]')!
    expect(chapterPicker.textContent).toContain('主题 77')
    const segments = [...host.querySelectorAll<HTMLButtonElement>('[aria-label="矩阵分段"] button')]
    expect(segments).toHaveLength(5)
    expect(segments[4].getAttribute('aria-current')).toBe('true')
    segments[0].click()
    await vi.waitFor(() => {
      expect(segments[0].getAttribute('aria-current')).toBe('true')
      expect(chapterPicker.textContent).toContain('主题 1')
      expect(host.querySelectorAll('[aria-label="本段章节"] button')).toHaveLength(18)
    })
    const chapterRows = host.querySelectorAll<HTMLElement>('.is-module-matrix > .tree-root-children > .tree-item > :is(.tree-node-row, .tree-leaf-row)')
    const matrixViewport = chapterRows[3].closest<HTMLElement>('.reader-mindmap-scroll, .reader-split-mindmap-scroll')!
    matrixViewport.setPointerCapture = vi.fn()
    const pressCard = (target: HTMLElement) => {
      const down = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'mouse', pointerId: 1, buttons: 1 })
      target.dispatchEvent(down)
      expect(down.defaultPrevented).toBe(false)
      expect(matrixViewport.setPointerCapture).not.toHaveBeenCalled()
      target.click()
    }
    pressCard(chapterRows[3])
    await vi.waitFor(() => expect(chapterPicker.textContent).toContain('主题 4'))
    chapterRows[1].click()
    chapterRows[2].click()
    await vi.waitFor(() => expect(chapterPicker.textContent).toContain('主题 3'))
    const matrixSearch = host.querySelector<HTMLInputElement>('input[aria-label="搜索章节标题"]')!
    matrixSearch.value = '主题 72'
    matrixSearch.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    matrixSearch.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await vi.waitFor(() => {
      expect(chapterPicker.textContent).toContain('主题 72')
      expect(currentNode()).toBe('0.71')
      expect(segments[3].getAttribute('aria-current')).toBe('true')
      expect(host.querySelector('[aria-label="章节详情"] .region-content p')?.textContent).toBe('第 72 章的正文示例。')
      expect(host.querySelector('[aria-label="章节详情"] .region-heading .region-content h3')?.textContent).toBe('主题 72')
      expect(host.querySelectorAll('[aria-label="章节详情"] .region-content > div > ul > li')).toHaveLength(2)
      expect(matrixSearch.value).toBe('')
    })
    const compareChapter = host.querySelector('[data-mindmap-node="0.70"]')?.closest('.tree-item')
    const compareToggle = compareChapter?.querySelector<HTMLButtonElement>('.tree-expand-step')
    expect(compareToggle).toBeTruthy()
    compareToggle!.click()
    await vi.waitFor(() => {
      const branches = host.querySelector('.tree-matrix-branches > [aria-label="主题 71的分支"]')
      expect(branches?.id).toBe(compareToggle?.getAttribute('aria-controls'))
      expect(branches?.textContent).toContain('第 71 章的对照正文。')
      expect(compareChapter?.querySelector(':scope > .tree-children')).toBeNull()
      expect(host.querySelector('.tree-matrix-current-chapter [aria-current="true"]')?.getAttribute('data-mindmap-node')).toBe('0.71')
      expect(host.querySelector('[aria-label="章节详情"] h3')?.textContent).toBe('主题 72')
    })
    // Re-selecting the current card must restore its branches after a comparison.
    const currentCard = host.querySelector<HTMLElement>('.tree-matrix-current-chapter .tree-node-row')!
    pressCard(currentCard)
    await vi.waitFor(() => {
      expect(compareToggle?.getAttribute('aria-expanded')).toBe('false')
      expect(currentCard.querySelector('.tree-expand-step')?.getAttribute('aria-expanded')).toBe('true')
    })
    button('下一章').click()
    await vi.waitFor(() => {
      expect(chapterPicker.textContent).toContain('主题 73')
      expect(currentNode()).toBe('0.72')
      expect(host.querySelector('[aria-label="章节详情"] h3')?.textContent).toBe('主题 73')
    })
    setLayout('modules')
    await vi.waitFor(() => expect(onCanvas()).toHaveLength(7))
    expect(host.querySelector('.mindmap-modules-footer nav [aria-current]')?.textContent).toContain('73–86')

    button('并排').click()
    await vi.waitFor(() => expect(host.querySelector('.reader-display-split .mindmap-modules')).not.toBeNull())
    store.activeHeadingId = store.currentDocument!.headings[44].id
    await vi.waitFor(() => expect(currentNode()).toBe('0.43'))
    expect(store.currentDocument?.source).toBe(source)
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('locates the document start, intro, timestamped chapter and chapter summary in split view', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{
    path: '会议记录.md',
    source: '开场白。\r\n\r\n讨论议题 00:05\r\n\r\n会议原文。',
  }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('.reader-display-switch')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('[aria-keyshortcuts="Control+Alt+M Meta+Alt+M"]')!.click()
    await nextTick()
    await selectLayout(host, 'clustered')
    const locate = [...host.querySelectorAll<HTMLButtonElement>('.reader-mindmap-actions button')]
      .find(button => button.textContent?.trim() === '定位原文')!
    const node = (path: string) => host.querySelector<HTMLButtonElement>(`[data-mindmap-node="${path}"]`)!
    const viewport = host.querySelector<HTMLElement>('.reader-viewport')!
    Object.defineProperties(viewport, { clientHeight: { value: 600 }, scrollHeight: { value: 2000 } })
    vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 900, 600))
    const scroll = vi.spyOn(viewport, 'scrollTo')
    for (const path of ['0', '0.0', '0.1']) {
      scroll.mockClear()
      node(path).click()
      await nextTick()
      expect(locate.disabled).toBe(false)
      locate.click()
      expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'instant' }))
    }
    node('0.1').parentElement!.querySelector<HTMLButtonElement>('.tree-expand-step')!.click()
    await nextTick()
    const summaryRegion = [...viewport.querySelectorAll<HTMLElement>('.virtual-regions > [data-region-id]')]
      .find(region => region.textContent?.trim() === '会议原文。')!
    vi.spyOn(summaryRegion, 'getBoundingClientRect')
      .mockImplementation(() => new DOMRect(0, 1000 - viewport.scrollTop, 400, 40))
    scroll.mockClear()
    node('0.1.0').click()
    await nextTick()
    expect(scroll).toHaveBeenCalledWith({ top: 884, behavior: 'instant' })
    expect(store.activeRegionId).toBe(summaryRegion.dataset.regionId)
    expect(locate.disabled).toBe(false)
    scroll.mockClear()
    locate.click()
    expect(scroll).toHaveBeenCalledWith({ top: 884, behavior: 'instant' })
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('shows representative chapter blocks while chapters are collapsed and jumps to the original code', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const source = [
    '# 工作笔记', '## 脚本', '```sh\n# 初始化脚本\nprintf "one"\nprintf "two"\nprintf "three"\n```',
    '## 公式章节', '$$\nx^2 + 1\n$$', '## 表格章节', '| Name | Value |\n| --- | --- |\n| Example | 42 |',
    '## 图片章节', '![参考图](example.png)',
    '## 课程文件', '├── 第一课.mp4\n└── 第二课.mp4',
    '## 课程资料', '```\n资料\n└── 讲义.pdf\n```',
  ].join('\n\n')
  await store.addOpenedFiles([{ path: 'notes/examples.md', source, assets: { 'notes/example.png': 'blob:https://moyue.example/example' } }], { persist: false })
  const codeRegion = store.currentDocument!.regions.find(region => region.type === 'code')!
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('.reader-display-switch')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('[aria-keyshortcuts="Control+Alt+M Meta+Alt+M"]')!.click()
    await nextTick()
    await selectLayout(host, 'clustered')
    const map = host.querySelector('.reader-split-mindmap-scroll')!
    expect(map.textContent).toContain('课程文件')
    expect(map.textContent).toContain('课程资料')
    expect(map.querySelectorAll('[data-preview-type="code"]')).toHaveLength(1)
    const code = map.querySelector('[data-preview-type="code"]')!
    expect(code.querySelector('code')?.textContent).toBe('# 初始化脚本\nprintf "one"\nprintf "two"\n…')
    expect(map.querySelector('[data-preview-type="math"] .math-block')).not.toBeNull()
    expect(map.querySelector('[data-preview-type="table"] table')?.textContent).toContain('Example')
    expect(map.querySelector('[data-preview-type="image"] img')?.getAttribute('alt')).toBe('参考图')
    expect(map.querySelector('.tree-summary-popover')).toBeNull()
    const viewport = host.querySelector<HTMLElement>('.reader-viewport')!
    const scroll = vi.spyOn(viewport, 'scrollTo')
    code.querySelector<HTMLButtonElement>('[aria-label="定位代码"]')!.click()
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'smooth' }))
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('opens flowchart playback from the mind map and lets the reader stop it', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{
    path: 'notes/flow.md',
    source: '# 文档\n\n## 阅读流程\n\n' + [
      '```mermaid', 'flowchart LR', 'A[读取] -->|原文| B[解析]', 'B --> C[阅读]', '```',
    ].join('\n'),
  }], { persist: false })

  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  const findButton = (root: ParentNode, label: string) => [...root.querySelectorAll('button')]
    .find(button => button.textContent?.trim() === label)

  try {
    await vi.waitFor(() => expect(findButton(host, '思维导图')).toBeDefined())
    findButton(host, '思维导图')!.click()
    await nextTick()
    const playButton = findButton(host, '播放数据流')
    expect(playButton).toBeDefined()
    playButton!.click()
    await nextTick()

    const viewer = document.querySelector('.viewer-overlay')!
    const paths = [...viewer.querySelectorAll<SVGPathElement>('path[marker-end]')]
    expect(paths).toHaveLength(2)
    const stopButton = findButton(viewer, '停止数据流')
    expect(stopButton).toBeDefined()
    stopButton!.click()
    await nextTick()
    const replayButton = findButton(viewer, '播放数据流')
    expect(replayButton).toBeDefined()

    const secondEdge = vi.fn((length: number) => ({ x: 200 + length, y: 24 }))
    Object.assign(paths[0], {
      getTotalLength: () => 100,
      getPointAtLength: (length: number) => ({ x: length, y: 24 }),
    })
    Object.assign(paths[1], { getTotalLength: () => 100, getPointAtLength: secondEdge })
    replayButton!.click()
    await vi.waitFor(() => expect(secondEdge).toHaveBeenCalled(), { timeout: 2500 })
    const dot = viewer.querySelector('.mermaid-flow-dot')!
    expect(Number(dot.getAttribute('cx'))).toBeGreaterThanOrEqual(200)
    findButton(viewer, '停止数据流')!.click()
    await nextTick()
    expect(viewer.querySelector('.mermaid-flow-dot')).toBeNull()
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('opens the mind map at the exact reading heading and restores the Markdown scroll position', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{
    path: 'notes/reading-position.md',
    source: '# 文档\n\n## 第一章\n\n### 注意事项\n\n第一章正文。\n\n## 第二章\n\n### 注意事项\n\n第二章正文。',
  }], { persist: false })

  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  const mode = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('.reader-display-switch button')]
    .find(button => button.textContent?.trim() === label)!
  const heading = store.currentDocument!.headings.filter(item => item.text === '注意事项')[1]
  try {
    await vi.waitFor(() => expect(mode('思维导图')).toBeDefined())
    const outlineTab = [...host.querySelectorAll<HTMLButtonElement>('.panel-tabs button')]
      .find(button => button.textContent?.trim() === '大纲')!
    outlineTab.click()
    const outlineButton = await vi.waitFor(() => {
      const button = host.querySelector<HTMLButtonElement>(`[data-outline-id="${heading.id}"]`)
      expect(button).not.toBeNull()
      return button!
    })
    outlineButton.click()
    expect(store.activeHeadingId).toBe(heading.id)
    const viewport = host.querySelector<HTMLElement>('.reader-viewport')!
    viewport.scrollTop = 360
    const restore = vi.spyOn(viewport, 'scrollTo')
    const center = vi.spyOn(HTMLElement.prototype, 'scrollIntoView')
    try {
      mode('思维导图').click()
      await nextTick()
      await selectLayout(host, 'balanced')
      const selected = host.querySelector<HTMLElement>('.is-mindmap-selected')
      expect(selected?.dataset.mindmapNode).toBe('0.1.0')
      expect(center).toHaveBeenCalledWith({ block: 'center', inline: 'center' })
      expect(center.mock.contexts).toContain(selected)
      expect(host.querySelector('[data-mindmap-node="0.0.0"]')).toBeNull()

      viewport.scrollTop = 36
      viewport.dispatchEvent(new Event('scroll'))
      expect(store.activeHeadingId).toBe(heading.id)
      mode('Markdown').click()
      await nextTick()
      expect(restore).toHaveBeenCalledWith({ top: 360, left: 0, behavior: 'instant' })

      const toggle = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', code: 'KeyM', ctrlKey: true, altKey: true, cancelable: true }))
      toggle()
      await nextTick()
      const map = host.querySelector('.reader-split-mindmap-scroll .is-balanced')!
      expect(map.querySelector('.tree-root-children:not(.tree-branches-left) [data-mindmap-node="0.0"]')).not.toBeNull()
      const leftChapter = map.querySelector<HTMLButtonElement>('.tree-branches-left [data-mindmap-node="0.1"]')!
      leftChapter.click()
      expect(store.activeHeadingId).toBe(store.currentDocument!.headings.find(item => item.text === '第二章')?.id)
      toggle()
      await nextTick()
      expect(mode('Markdown').getAttribute('aria-selected')).toBe('true')
    } finally {
      center.mockRestore()
    }
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('selects titles separately, disambiguates matches, and preserves branches after reading the source', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{
    path: 'notes/navigation.md',
    source: '# 文档\n\n## 第一章\n\n### 当前受理额度\n\n第一章原文。\n\n## 第二章\n\n### 当前受理额度\n\n第二章原文。',
  }], { persist: false })

  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  const button = (label: string) => [...host.querySelectorAll('button')].find(element => element.textContent?.trim() === label)!
  const selected = () => host.querySelector<HTMLElement>('.is-mindmap-selected')
  const node = (path: string) => host.querySelector<HTMLElement>(`[data-mindmap-node="${path}"]`)
  const toggle = (path: string) => node(path)!.parentElement!.querySelector<HTMLButtonElement>('.tree-expand-step')!
  try {
    await vi.waitFor(() => expect(button('思维导图')).toBeDefined())
    button('思维导图').click()
    await nextTick()
    await selectLayout(host, 'balanced')
    const toolbar = host.querySelector('.reader-mindmap-heading')
    const viewport = host.querySelector('.reader-viewport')!
    expect(toolbar?.parentElement?.nextElementSibling).toBe(viewport)
    node('0.0')!.click()
    await nextTick()
    expect(selected()).toBe(node('0.0'))
    expect(toggle('0.0').getAttribute('aria-expanded')).toBe('false')
    toggle('0.0').click()
    await nextTick()
    node('0.0')!.click()
    await nextTick()
    expect(toggle('0.0').getAttribute('aria-expanded')).toBe('true')
    expect(node('0.0.0')).not.toBeNull()
    const search = host.querySelector<HTMLInputElement>('input[aria-label="搜索节点"]')!
    search.value = '当前受理额度'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    await nextTick()
    expect(selected()?.dataset.mindmapNode).toBe('0.0.0')
    host.querySelector<HTMLButtonElement>('[aria-label="下一个匹配节点"]')!.click()
    await nextTick()
    expect(selected()?.dataset.mindmapNode).toBe('0.1.0')
    host.querySelector<HTMLButtonElement>('[aria-label="上一个匹配节点"]')!.click()
    await nextTick()
    const matches = [...host.querySelectorAll<HTMLButtonElement>('.reader-mindmap-results button')]
    expect(matches.map(match => match.textContent)).toEqual(['第一章 → 当前受理额度', '第二章 → 当前受理额度'])
    matches[1].click()
    await nextTick()
    expect(selected()).toBe(node('0.1.0'))
    expect(document.activeElement).toBe(selected())
    expect(host.querySelector('.reader-mindmap-results')).toBeNull()

    button('聚焦分支').click()
    await nextTick()
    expect(host.querySelector('.is-mindmap-dimmed')?.textContent).toContain('第一章')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
    await nextTick()
    expect(host.querySelector('.is-mindmap-dimmed')).toBeNull()
    button('定位原文').click()
    await nextTick()
    await nextTick()
    expect(button('并排').getAttribute('aria-selected')).toBe('true')
    const splitMap = host.querySelector('[role="region"][aria-label="并排思维导图"]')
    expect(splitMap?.previousElementSibling).toBe(toolbar)
    expect(splitMap?.querySelector('.is-mindmap-selected')?.getAttribute('data-mindmap-node')).toBe('0.1.0')
    expect(store.activeHeadingId).toBe(store.currentDocument?.headings.filter(heading => heading.text === '当前受理额度')[1]?.id)
    expect(toggle('0.0').getAttribute('aria-expanded')).toBe('false')
    toggle('0.0').click()
    await nextTick()
    expect(selected()).toBe(node('0.1.0'))
    expect(toggle('0.0').getAttribute('aria-expanded')).toBe('true')
    toggle('0.0').click()
    await nextTick()
    node('0.0')!.click()
    await nextTick()
    expect(toggle('0.0').getAttribute('aria-expanded')).toBe('false')

    button('回到导图节点').click()
    await nextTick()
    expect(button('思维导图').getAttribute('aria-selected')).toBe('true')
    expect(toolbar?.parentElement?.nextElementSibling).toBe(viewport)
    expect(selected()?.dataset.mindmapNode).toBe('0.1.0')
    expect(toggle('0.0').getAttribute('aria-expanded')).toBe('true')
    button('回到中心').click()
    await nextTick()
    expect(selected()?.dataset.mindmapNode).toBe('0')
    expect(toggle('0.1').getAttribute('aria-expanded')).toBe('true')
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})
