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

    const origin = viewport.querySelector(originSelector)!
    expect(pointer(origin, 'pointerdown', 100, 100, { shiftKey: origin === node })).toBe(false)
    expect(capture).toHaveBeenCalledWith(1)
    expect(viewport.hasAttribute('data-mindmap-panning')).toBe(true)
    pointer(viewport, 'pointermove', 15, 25, { pointerId: 2 })
    expect(scroll).not.toHaveBeenCalled()
    pointer(viewport, 'pointermove', 70, 55)
    expect(scroll).toHaveBeenLastCalledWith({ left: 30, top: 45, behavior: 'instant' })
    pointer(viewport, 'pointermove', 80, 70)
    expect(scroll).toHaveBeenLastCalledWith({ left: -10, top: -15, behavior: 'instant' })
    pointer(viewport, endEvent, 80, 70)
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

    const canvas = host.querySelector<HTMLElement>(selector)!
    const toggle = canvas.querySelector<HTMLButtonElement>('.tree-root-row > .tree-expand-step')!
    const scroll = vi.spyOn(canvas, 'scrollBy')
    // Happy DOM uses fixed geometry, so supply the displacement caused by the new layout.
    vi.spyOn(toggle, 'getBoundingClientRect').mockImplementation(() =>
      toggle.getAttribute('aria-expanded') === 'true' ? new DOMRect(400, 270) : new DOMRect(100, 200),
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
    await vi.waitFor(() => expect(host.querySelector('.tree-root')?.textContent).toContain('大纲'))
    const intro = host.querySelector<HTMLButtonElement>('.tree-root-intro .tree-summary-leaf')!
    expect(intro.dataset.mindmapNode).toBe('0.0')
    expect(host.querySelector('.tree-root-children .tree-branch-label')?.getAttribute('data-mindmap-node')).toBe('0.1')
    const canvas = host.querySelector<HTMLElement>('.reader-mindmap-scroll')!
    const canvasLeft = 260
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
    expect(rightPopover.style.getPropertyValue('--summary-left')).toBe(`${canvasRight - 103 - 10 - 560}px`)

    canvasRight = canvasLeft + 420
    introBounds.mockReturnValue(new DOMRect(canvasRight - 103, 100, 100, 40))
    window.dispatchEvent(new Event('resize'))
    expect(rightPopover.style.getPropertyValue('--summary-left')).toBe(`${canvasLeft + 8}px`)
    expect(rightPopover.style.getPropertyValue('--summary-width')).toBe('404px')

    mode('Markdown').click()
    await nextTick()
    expect(mode('Markdown').getAttribute('aria-selected')).toBe('true')
    expect(host.querySelector('.reader-markdown')?.textContent).toContain('章节内容。')
  } finally {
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
    if (tab === '思维导图') {
      const canvas = host.querySelector('.reader-mindmap-scroll')!
      const motion = host.querySelector<HTMLButtonElement>('.reader-mindmap-options [aria-pressed]')!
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
    const intro = host.querySelector('.reader-split-mindmap-scroll .tree-root-intro')!
    expect(intro.querySelector('img[alt="流程概览"]')?.getAttribute('src')).toBe(leadUrl)
    expect(intro.querySelector('img[alt="章节配图"]')).toBeNull()
    const original = host.querySelector<HTMLElement>(`[data-region-id="${imageRegion.id}"]`)!
    const scroll = vi.spyOn(original, 'scrollIntoView')
    intro.querySelector<HTMLButtonElement>('button[aria-label="定位原图"]')!.click()
    expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
    intro.querySelector<HTMLButtonElement>('button[aria-label="放大查看 流程概览"]')!.click()
    await nextTick()
    expect(document.querySelector('.viewer-overlay .image-viewer img')?.getAttribute('src')).toBe(leadUrl)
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
  const [intro, chapter, body] = store.currentDocument!.regions
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('.reader-display-switch')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('[aria-keyshortcuts="Control+Alt+M Meta+Alt+M"]')!.click()
    await nextTick()
    const locate = [...host.querySelectorAll<HTMLButtonElement>('.reader-mindmap-actions button')]
      .find(button => button.textContent?.trim() === '定位原文')!
    const node = (path: string) => host.querySelector<HTMLButtonElement>(`[data-mindmap-node="${path}"]`)!
    const scrollIntoView = (regionId: string) => vi.spyOn(host.querySelector<HTMLElement>(`[data-region-id="${regionId}"]`)!, 'scrollIntoView')
    const introScroll = scrollIntoView(intro.id)
    const chapterScroll = scrollIntoView(chapter.id)
    const bodyScroll = scrollIntoView(body.id)
    for (const [path, scroll] of [['0', introScroll], ['0.0', introScroll], ['0.1', chapterScroll]] as const) {
      scroll.mockClear()
      node(path).click()
      await nextTick()
      expect(locate.disabled).toBe(false)
      locate.click()
      expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
    }
    node('0.1').parentElement!.querySelector<HTMLButtonElement>('.tree-expand-step')!.click()
    await nextTick()
    node('0.1.0').click()
    await nextTick()
    expect(locate.disabled).toBe(false)
    locate.click()
    expect(bodyScroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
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
    const original = host.querySelector<HTMLElement>(`[data-region-id="${codeRegion.id}"]`)!
    const scroll = vi.spyOn(original, 'scrollIntoView')
    code.querySelector<HTMLButtonElement>('[aria-label="定位代码"]')!.click()
    expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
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
