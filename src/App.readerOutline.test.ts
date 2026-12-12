// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { createPinia } from 'pinia'
import { createApp, nextTick } from 'vue'
import App from './App.vue'
import { useReaderStore } from './stores/reader'

vi.mock('./startup', () => ({ startupStylesReady: Promise.resolve() }))

it('toggles the toolbar and reader sidebar between expanded and collapsed states', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path: 'sidebar.md', source: '# Sidebar' }], { persist: false })

  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('.outline-panel-toggle')).not.toBeNull())
    const rail = host.querySelector<HTMLButtonElement>('.rail-collapse')!
    expect(rail.getAttribute('aria-expanded')).toBe('true')
    rail.click()
    await nextTick()
    expect(rail.getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelector('#workspace-rail')?.getAttribute('style')).toContain('display: none')
    rail.click()
    await nextTick()
    expect(rail.getAttribute('aria-expanded')).toBe('true')

    host.querySelector<HTMLButtonElement>('.outline-panel-toggle')!.click()
    await nextTick()
    const expand = host.querySelector<HTMLButtonElement>('.reader-tabbar > .outline-panel-expand:first-child')!
    expect(expand.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(expand)
    expect(host.querySelector('#reader-sidebar')?.classList.contains('is-collapsed')).toBe(true)

    expand.click()
    await nextTick()
    const collapse = host.querySelector<HTMLButtonElement>('.outline-panel-toggle')!
    expect(collapse.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(collapse)
    expect(host.querySelector('#reader-sidebar')?.classList.contains('is-collapsed')).toBe(false)
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('indents skipped heading depths by their actual nesting and collapses the matching branch', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{
    path: 'outline.md',
    source: '### First\n\n##### Child\n\n###### Grandchild\n\n#### Sibling\n\n### Second\n\n#### Second Child',
  }], { persist: false })

  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const outlineTab = await vi.waitFor(() => {
      const button = [...host.querySelectorAll<HTMLButtonElement>('.panel-tabs button')]
        .find(button => button.textContent?.trim() === '大纲')
      expect(button).toBeDefined()
      return button!
    })
    outlineTab.click()
    await nextTick()
    const chapterButtons = () => [...host.querySelectorAll<HTMLButtonElement>('#reader-sidebar .outline-heading-button.has-character')]
    expect(chapterButtons().map(button => button.textContent?.trim())).toEqual(['First', 'Second'])
    expect(host.querySelectorAll('.outline-character')).toHaveLength(2)
    expect(host.querySelector('nav[aria-label="章节导航"]')).toBeNull()

    const secondChapter = chapterButtons()[1]
    const secondHeading = store.currentDocument!.headings[4]
    const secondRegion = host.querySelector<HTMLElement>(`[data-region-id="${secondHeading.regionId}"]`)!
    const regionScroll = vi.spyOn(secondRegion, 'scrollIntoView')
    const viewport = host.querySelector<HTMLElement>('.reader-viewport')!
    Object.defineProperties(viewport, { clientHeight: { value: 600 }, scrollHeight: { value: 2000 } })
    viewport.getBoundingClientRect = () => new DOMRect(0, 100, 900, 600)
    secondRegion.getBoundingClientRect = () => new DOMRect(0, 1000 - viewport.scrollTop, 800, 40)
    const viewportScroll = vi.spyOn(viewport, 'scrollTo')
    secondChapter.click()
    await nextTick()
    expect(viewportScroll).toHaveBeenCalledWith({ top: 884, behavior: 'instant' })
    expect(regionScroll).not.toHaveBeenCalled()
    expect(secondChapter.getAttribute('aria-current')).toBe('location')

    const rows = () => [...host.querySelectorAll<HTMLElement>('.outline-row')].map(row => [
      row.querySelector('.outline-heading-button')?.textContent?.trim(),
      row.style.getPropertyValue('--outline-level'),
    ])
    expect(rows()).toEqual([['First', '0'], ['Child', '1'], ['Grandchild', '2'], ['Sibling', '1'], ['Second', '0'], ['Second Child', '1']])
    expect([...host.querySelectorAll('.outline-subchapter .outline-heading-label')].map(label => label.textContent)).toEqual(['Child', 'Grandchild', 'Sibling', 'Second Child'])

    host.querySelector<HTMLButtonElement>('.outline-toggle[aria-label="折叠 Child"]')!.click()
    await nextTick()
    expect(rows()).toEqual([['First', '0'], ['Child', '1'], ['Sibling', '1'], ['Second', '0'], ['Second Child', '1']])

    host.querySelector<HTMLButtonElement>('.outline-toolbar button[aria-label="折叠全部章节"]')!.click()
    await nextTick()
    expect(rows()).toEqual([['First', '0'], ['Second', '0']])

    secondChapter.click()
    await nextTick()
    expect(rows()).toEqual([['First', '0'], ['Second', '0']])

    host.querySelector<HTMLButtonElement>('.outline-toggle[aria-label="展开 Second"]')!.click()
    await nextTick()
    expect(rows()).toEqual([['First', '0'], ['Second', '0'], ['Second Child', '1']])

    host.querySelector<HTMLButtonElement>('.outline-toggle[aria-label="展开 First"]')!.click()
    await nextTick()
    expect(rows()).toEqual([['First', '0'], ['Child', '1'], ['Sibling', '1'], ['Second', '0'], ['Second Child', '1']])

    host.querySelector<HTMLButtonElement>('.outline-toolbar button[aria-label="展开全部章节"]')!.click()
    await nextTick()
    expect(rows()).toHaveLength(6)

    const childHeading = store.currentDocument!.headings[1]
    const childButton = host.querySelector<HTMLButtonElement>(`[data-outline-id="${childHeading.id}"]`)!
    childButton.click()
    await nextTick()
    expect(childButton.getAttribute('aria-current')).toBe('location')
    expect(chapterButtons()[0].classList.contains('active-chapter')).toBe(true)
    expect(chapterButtons()[0].hasAttribute('aria-current')).toBe(false)

    const additionalSections = Array.from({ length: 22 }, (_, index) => `## Chapter ${index + 3}`)
    await store.addOpenedFiles([{
      path: 'titled-outline.md',
      source: ['# Document title', '## Setup', '### Install', '## Usage', ...additionalSections].join('\n\n'),
    }], { persist: false })
    await nextTick()
    expect(chapterButtons().slice(0, 2).map(button => button.textContent?.trim())).toEqual(['Setup', 'Usage'])
    const characters = [...host.querySelectorAll<HTMLElement>('.outline-character')]
    expect(new Set(characters.map(character => character.dataset.shape)).size).toBe(12)
    expect(new Set(characters.map(character => [character.dataset.shape, character.dataset.face, character.style.getPropertyValue('--character-hue')].join('/'))).size).toBe(24)
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('keeps the clicked heading active when the jump emits a scroll event at the same position', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{
    path: 'first-jump.md',
    source: Array.from({ length: 24 }, (_, index) => `## Chapter ${index + 1}\n\nParagraph ${index + 1}.`).join('\n\n'),
  }], { persist: false })

  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const outlineTab = await vi.waitFor(() => {
      const button = [...host.querySelectorAll<HTMLButtonElement>('.panel-tabs button')]
        .find(button => button.textContent?.trim() === '大纲')
      expect(button).toBeDefined()
      return button!
    })
    outlineTab.click()
    await nextTick()

    const target = store.currentDocument!.headings[8]
    const targetButton = host.querySelector<HTMLButtonElement>(`[data-outline-id="${target.id}"]`)!
    targetButton.click()
    await nextTick()
    expect(store.activeHeadingId).toBe(target.id)

    // A scroll notification at the landing position can still put the reading
    // line over an earlier region when the viewport cannot move farther.
    const viewport = host.querySelector<HTMLElement>('.reader-viewport')!
    Object.defineProperties(viewport, { clientHeight: { value: 700 }, scrollHeight: { value: 6000 } })
    viewport.getBoundingClientRect = () => new DOMRect(0, 0, 900, 700)
    const blocks = [...host.querySelectorAll<HTMLElement>('.reader-viewport [data-region-id]')]
    blocks.slice(0, 4).forEach((block, index) => {
      block.getBoundingClientRect = () => new DOMRect(0, index * 200 - viewport.scrollTop, 900, 80)
    })
    viewport.scrollTop = 0
    viewport.dispatchEvent(new Event('scroll'))
    await new Promise<void>(resolve => window.setTimeout(resolve, 260))

    expect(store.activeHeadingId).toBe(target.id)
    expect(targetButton.getAttribute('aria-current')).toBe('location')
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('aligns an offscreen chapter to its rendered position after mounting it', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{
    path: 'long-outline.md',
    source: [
      '## Previous chapter',
      ...Array.from({ length: 260 }, (_, index) => `Paragraph ${index}.`),
      '### Previous subsection',
      '## Target chapter',
      'More content.',
    ].join('\n\n'),
  }], { persist: false })

  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const outlineTab = await vi.waitFor(() => {
      const button = [...host.querySelectorAll<HTMLButtonElement>('.panel-tabs button')]
        .find(button => button.textContent?.trim() === '大纲')
      expect(button).toBeDefined()
      return button!
    })
    outlineTab.click()
    await nextTick()

    const document = store.currentDocument!
    const [, previous, target] = document.headings
    const viewport = host.querySelector<HTMLElement>('.reader-viewport')!
    const targetSelector = `[data-region-id="${target.regionId}"]`
    const targetButton = host.querySelector<HTMLButtonElement>(`[data-outline-id="${target.id}"]`)!
    expect(viewport.querySelector(targetSelector)).toBeNull()

    Object.defineProperties(viewport, { clientHeight: { value: 600 }, scrollHeight: { value: 19_000 } })
    viewport.getBoundingClientRect = () => new DOMRect(0, 100, 900, 600)
    vi.spyOn(viewport, 'scrollTo').mockImplementation((options?: ScrollToOptions | number) => {
      if (typeof options !== 'object') return
      viewport.scrollTop = options.top ?? 0
      viewport.dispatchEvent(new Event('scroll'))
    })
    const realTargetTop = 17_864
    const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const index = document.regions.findIndex(region => region.id === this.dataset.regionId)
      return index < 0 ? new DOMRect() : new DOMRect(0, 100 + index * 68 + 48 - viewport.scrollTop, 900, 60)
    })
    try {
      // Estimated heights leave the target below the top margin until it is mounted and measured.
      targetButton.click()
      await vi.waitFor(() => {
        const targetBlock = viewport.querySelector<HTMLElement>(targetSelector)
        expect(targetBlock).not.toBeNull()
        expect(targetBlock!.getBoundingClientRect().top).toBe(116)
        expect(viewport.scrollTop).toBe(realTargetTop - 16)
      }, { timeout: 500 })

      viewport.dispatchEvent(new Event('pointerdown'))
      viewport.dispatchEvent(new Event('scroll'))
      await vi.waitFor(() => expect(store.activeRegionId).toBe(target.regionId))
      expect(targetButton.getAttribute('aria-current')).toBe('location')

      viewport.scrollTop = realTargetTop - 68 - 204 + 4
      viewport.dispatchEvent(new Event('scroll'))
      await vi.waitFor(() => expect(store.activeHeadingId).toBe(previous.id))
    } finally {
      bounds.mockRestore()
    }
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it.each(['Markdown', '并排'])('keeps an explicitly selected timestamped chapter active at the scroll limit in %s', async (mode) => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  store.applyTheme(store.themes.find(theme => theme.manifest.id === 'sketch-notebook')!)
  await store.addOpenedFiles([{
    path: 'course.md',
    source: '## 三、企业级AI应用主流形态 02:48\n\n### 7）扣子编程入口与旧版切换 06:22\n\n## 四、构建企业产品咨询智能体 07:01\n\n### 1. 创建智能体并命名 07:16',
  }], { persist: false })

  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('button')]
      .find(button => button.textContent?.trim() === label)
    const displayMode = await vi.waitFor(() => {
      expect(button(mode)).toBeDefined()
      return button(mode)!
    })
    displayMode.click()
    button('大纲')!.click()
    await nextTick()

    const viewport = host.querySelector<HTMLElement>('.reader-viewport')!
    const [first, previous, target, last] = store.currentDocument!.headings
    const block = (id: string) => viewport.querySelector<HTMLElement>(`[data-region-id="${id}"]`)!
    const outline = (id: string) => host.querySelector<HTMLButtonElement>(`[data-outline-id="${id}"]`)!
    Object.defineProperties(viewport, { clientHeight: { value: 600 }, scrollHeight: { value: 1000 } })
    viewport.getBoundingClientRect = () => new DOMRect(0, 0, 900, 600)
    block(first.regionId).getBoundingClientRect = () => new DOMRect(0, 520 - viewport.scrollTop, 420, 35)
    block(previous.regionId).getBoundingClientRect = () => new DOMRect(0, 570 - viewport.scrollTop, 420, 65)
    block(target.regionId).getBoundingClientRect = () => new DOMRect(0, 650 - viewport.scrollTop, 420, 35)
    block(last.regionId).getBoundingClientRect = () => new DOMRect(0, 700 - viewport.scrollTop, 420, 35)
    viewport.scrollTop = 400
    viewport.dispatchEvent(new Event('scroll'))
    await vi.waitFor(() => expect(store.activeHeadingId).toBe(previous.id))

    // The chapter is visible below the reading line. At the end of the document,
    // clicking it cannot change scrollTop, so the browser sends no scroll event.
    outline(target.id).click()
    await nextTick()
    expect(viewport.scrollTop).toBe(400)
    expect(store.activeRegionId).toBe(target.regionId)
    expect(outline(target.id).getAttribute('aria-current')).toBe('location')

    await vi.waitFor(() => expect(store.progress[store.currentDocumentId!]?.headingId).toBe(target.id))
    const saveProgress = vi.spyOn(store, 'setProgress')
    viewport.dispatchEvent(new Event('scroll'))
    await vi.waitFor(() => expect(saveProgress).toHaveBeenCalledWith(1, target.regionId, target.id, store.currentDocumentId))
    expect(outline(target.id).getAttribute('aria-current')).toBe('location')
    viewport.scrollTop = 390
    viewport.dispatchEvent(new Event('scroll'))
    await vi.waitFor(() => expect(outline(previous.id).getAttribute('aria-current')).toBe('location'))
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('keeps top alignment for an outline click made while HTML preview is loading', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path: 'html-outline.md', source: '# Intro\n\n## Target' }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('button')]
      .find(button => button.textContent?.trim() === label)
    await vi.waitFor(() => expect(button('HTML')).toBeDefined())
    button('大纲')!.click()
    button('HTML')!.click()
    const frame = await vi.waitFor(() => {
      const preview = host.querySelector<HTMLIFrameElement>('iframe[title="HTML 网页预览"]')
      expect(preview).not.toBeNull()
      return preview!
    })
    const target = store.currentDocument!.headings[1]
    const outline = host.querySelector<HTMLButtonElement>(`[data-outline-id="${target.id}"]`)!
    const frameDocument = document.implementation.createHTMLDocument()
    Object.defineProperty(frame, 'contentDocument', { value: frameDocument })
    Object.defineProperty(frameDocument, 'URL', { configurable: true, value: 'about:blank' })
    outline.click()

    const targetElement = frameDocument.body.appendChild(frameDocument.createElement('h2'))
    targetElement.dataset.previewHeading = target.id
    targetElement.getBoundingClientRect = () => new DOMRect(0, 720, 600, 32)
    const scrolling = frameDocument.documentElement
    Object.defineProperty(frameDocument, 'scrollingElement', { value: scrolling })
    const scroll = vi.spyOn(scrolling, 'scrollTo')
    Object.defineProperty(frameDocument, 'URL', { value: 'about:srcdoc' })
    frame.dispatchEvent(new Event('load'))
    await nextTick()

    expect(scroll).toHaveBeenCalledWith({ top: 704, behavior: 'instant' })
    expect(outline.getAttribute('aria-current')).toBe('location')
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})
