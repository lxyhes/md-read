// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { createPinia } from 'pinia'
import { createApp, nextTick } from 'vue'
import App from './App.vue'
import * as fileService from './fileService'
import { useReaderStore } from './stores/reader'

vi.mock('./startup', () => ({ startupStylesReady: Promise.resolve() }))

it('groups recent documents by folder, limits previews, and searches across the full history', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([
    { path: 'E:\\Work\\Notes\\first.md', source: '# 第一篇' },
    ...Array.from({ length: 8 }, (_, i) => ({
      path: `e:/work/notes/document-${i}.md`,
      source: '# 项目记录',
    })),
    { path: 'D:/Personal/Notes/idea.md', source: '# 想法' },
    { path: 'loose.md', source: '# 临时笔记' },
  ], { persist: false, localizeImages: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)

  const groups = () => [...host.querySelectorAll<HTMLButtonElement>('.library-recent-summary')]
  const rows = () => host.querySelectorAll('.library-recent-document')

  try {
    await vi.waitFor(() => expect(host.querySelector('.reader-page')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('[aria-label="阅读空间"]')!.click()
    await vi.waitFor(() => expect(groups()).toHaveLength(3))
    const toolbar = host.querySelector('.library-page .toolbar-actions')
    const toolbarLabels = [...toolbar!.querySelectorAll('button')].map(button => button.textContent?.trim())
    expect(toolbarLabels).toEqual(expect.arrayContaining(['粘贴并格式化', '导入 Markdown']))
    expect(host.querySelector('.library-page .import-card')).toBeNull()
    expect(groups().map(group => group.getAttribute('aria-expanded'))).toEqual(['true', 'false', 'false'])
    expect(groups().map(group => group.querySelector('strong')?.textContent))
      .toEqual(['Notes', 'Notes', '无文件夹'])
    expect(groups().map(group => group.title))
      .toEqual(['E:/Work/Notes', 'D:/Personal/Notes', ''])
    expect(rows()).toHaveLength(8)
    const more = host.querySelector<HTMLButtonElement>('.library-recent-more')!
    more.click()
    await nextTick()
    expect(rows()).toHaveLength(9)
    more.click()
    await nextTick()
    expect(rows()).toHaveLength(8)
    groups()[1].click()
    await nextTick()
    expect(rows()).toHaveLength(9)

    const search = host.querySelector<HTMLInputElement>('.library-search input')!
    search.value = 'work\\notes\\document-7'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.waitFor(() => expect(groups()).toHaveLength(1))
    expect(groups()[0].getAttribute('aria-expanded')).toBe('true')
    expect(rows()).toHaveLength(1)
    expect(rows()[0].querySelector('.library-recent-open')?.getAttribute('title'))
      .toBe('e:/work/notes/document-7.md')
    search.value = ''
    search.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.waitFor(() => expect(groups()).toHaveLength(3))
    expect(groups()[1].getAttribute('aria-expanded')).toBe('true')

    const shortcuts = [
      ['收藏夹', '.favorites-page'],
      ['AI 知识库', '.knowledge-page'],
      ['阅读主题', '.themes-page'],
    ]
    for (const [label, page] of shortcuts) {
      const button = [...host.querySelectorAll<HTMLButtonElement>('.library-shortcuts button')]
        .find((item) => item.querySelector('strong')?.textContent === label)
      button!.click()
      await vi.waitFor(() => expect(host.querySelector(page), label).not.toBeNull())
      host.querySelector<HTMLButtonElement>('[aria-label="阅读空间"]')!.click()
      await nextTick()
    }
    const continueButton = host.querySelector<HTMLButtonElement>('.hero-continue')!
    expect(continueButton.title).toBe('loose.md')
    continueButton.click()
    await vi.waitFor(() => expect(host.querySelector('.reader-page')).not.toBeNull())
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('shows three recent desktop folders in pin order and reopens the chosen path', async () => {
  localStorage.setItem('moyue:recent-folders', JSON.stringify([
    { path: 'E:/Notes/New', pinned: false, openedAt: 4 },
    { path: 'E:/Notes/Pinned', pinned: true, openedAt: 1 },
    { path: 'D:/Other/New', pinned: false, openedAt: 3 },
    { path: 'E:/Notes/Old', pinned: false, openedAt: 2 },
  ]))
  const openFolder = vi.spyOn(fileService, 'openMarkdownFolderAt')
    .mockResolvedValue([{ path: 'D:/Other/New/test.md', source: '# 从文件夹打开' }])
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)

  try {
    expect(host.querySelector('.library-folder-shelf')).toBeNull()
    host.querySelector<HTMLButtonElement>('[aria-label="当前阅读"]')!.click()
    await nextTick()
    vi.stubGlobal('isTauri', true)
    host.querySelector<HTMLButtonElement>('[aria-label="阅读空间"]')!.click()
    await nextTick()
    const cards = [...host.querySelectorAll<HTMLButtonElement>('.library-folder-cards button')]
    expect(cards.map((card) => card.title)).toEqual(['E:/Notes/Pinned', 'E:/Notes/New', 'D:/Other/New'])
    expect(cards[0].textContent).toContain('已置顶')
    vi.unstubAllGlobals()
    cards[2].click()
    expect(openFolder).toHaveBeenCalledWith('D:/Other/New')
    await vi.waitFor(() => expect(store.currentDocument?.path).toBe('D:/Other/New/test.md'))
  } finally {
    app.unmount()
    host.remove()
    openFolder.mockRestore()
    vi.unstubAllGlobals()
    localStorage.clear()
  }
})
