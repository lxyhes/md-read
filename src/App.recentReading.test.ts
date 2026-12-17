// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { createPinia } from 'pinia'
import { createApp, nextTick } from 'vue'
import App from './App.vue'
import * as fileService from './fileService'
import { useReaderStore } from './stores/reader'
import { readingTimeLabel, recentEntry, resumeDetails } from './recentReading'

vi.mock('./startup', () => ({ startupStylesReady: Promise.resolve() }))

it('uses local calendar days across midnight and year boundaries', () => {
  const now = new Date(2026, 0, 1, 0, 5).getTime()
  expect(readingTimeLabel(now - 600000, now, true)).toBe('昨天 23:55')
  expect(readingTimeLabel(now - 120000, now)).toBe('2 分钟前')
  expect(readingTimeLabel(new Date(2025, 10, 3).getTime(), now)).toBe('2025年11月3日')
})

it('resumes the latest unfinished document from stored history and respects removals', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles(['older', 'book', 'done', 'new'].map(name => ({
    path: name + '.md', source: '# ' + name + '\n\n## 泛型约束\n\n示例',
  })), { persist: false })
  const now = Date.now()
  for (const [index, name] of ['older', 'book', 'done'].entries()) {
    const doc = store.documents.find(item => item.path === name + '.md')!
    const progress = { documentId: doc.id, scrollPercent: name === 'done' ? 1 : .72,
      headingId: doc.headings[1].id, regionId: null, updatedAt: now - (3 - index) * 60000, readingTime: 0 }
    localStorage.setItem('moyue:progress:' + doc.id, JSON.stringify(progress))
    if (name === 'book') {
      expect(resumeDetails(recentEntry({ ...doc, estimatedReadMinutes: 25 }, progress)).duration).toBe('预计剩余 7 分钟')
    }
  }
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  const card = () => host.querySelector<HTMLButtonElement>('.hero-continue')!
  try {
    await vi.waitFor(() => expect(host.querySelector('.reader-page')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('[aria-label="阅读空间"]')!.click()
    await vi.waitFor(() => expect(card()?.title).toBe('book.md'))
    expect(card().textContent).toContain('泛型约束')
    expect(card().textContent).toContain('72%')
    const rows = [...host.querySelectorAll<HTMLButtonElement>('.library-recent-open')]
    expect(rows.map(row => row.title)).toEqual(['done.md', 'book.md', 'older.md', 'new.md'])
    expect(rows[0].textContent).toContain('已读完')
    expect(rows[1].textContent).toContain('2 分钟前')
    store.removeRecentDocuments([store.documents.find(doc => doc.path === 'book.md')!.id])
    await nextTick()
    expect(card().title).toBe('older.md')
    card().click()
    await vi.waitFor(() => expect(store.currentDocument?.path).toBe('older.md'))
    expect(store.progress[store.currentDocumentId!]?.scrollPercent).toBe(.72)
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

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
