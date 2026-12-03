// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { createPinia } from 'pinia'
import { createApp, nextTick } from 'vue'
import App from './App.vue'
import { createMarkdownFile, listDirectoryFiles, listFileSystemEntries, readMarkdownPath } from './fileService'
import { useReaderStore } from './stores/reader'

vi.mock('./startup', () => ({ startupStylesReady: Promise.resolve() }))
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  isTauri: () => true,
  invoke: vi.fn(async (command, args) => command === 'tracked_directory' ? args.path : []),
}))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn().mockResolvedValue(() => {}) }))
vi.mock('@tauri-apps/plugin-sql', () => ({
  default: { load: vi.fn().mockResolvedValue({ select: vi.fn().mockResolvedValue([]), execute: vi.fn().mockResolvedValue({}) }) },
}))
vi.mock('./fileService', async importOriginal => ({
  ...await importOriginal<typeof import('./fileService')>(),
  createMarkdownFile: vi.fn(),
  readMarkdownPath: vi.fn(),
  listDirectoryFiles: vi.fn().mockResolvedValue([]),
  listFileSystemEntries: vi.fn(),
  watchDirectoryPath: vi.fn(),
  watchMarkdownPath: vi.fn(),
}))

it('selects the new Markdown in a collapsed folder and opens a writable editor', async () => {
  const root = 'E:/notes'
  const folder = `${root}/project`
  const originalPath = `${root}/index.md`
  const newPath = `${folder}/draft.md`
  const originalSource = '# Index'
  const newSource = '# draft\n\n'
  const entry = (path: string, isDirectory: boolean) => ({ path, name: path.split('/').pop()!, isDirectory })
  let created = false
  vi.mocked(listFileSystemEntries).mockImplementation(async path => {
    if (path === root) return [entry(folder, true), entry(originalPath, false)]
    return path === folder && created ? [entry(newPath, false)] : []
  })
  vi.mocked(createMarkdownFile).mockImplementation(async () => { created = true })
  vi.mocked(readMarkdownPath).mockResolvedValue(newSource)
  localStorage.setItem('moyue:editor-mode', 'preview')

  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path: originalPath, source: originalSource }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  const row = (path: string) => host.querySelector(`[data-filesystem-path="${path}"]`)
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView')

  try {
    await vi.waitFor(() => expect(row(folder)?.getAttribute('aria-expanded')).toBe('false'))
    row(folder)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    const create = await vi.waitFor(() => {
      const item = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(button => button.textContent?.trim() === '新建文件')
      expect(item).toBeDefined()
      return item!
    })
    create.click()
    const dialog = await vi.waitFor(() => {
      const element = document.querySelector('[role="dialog"]')
      expect(element?.querySelector('input')).toBeTruthy()
      return element!
    })
    const input = dialog.querySelector('input')!
    input.value = 'draft.md'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(document.activeElement).toBe(input)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }))
    await nextTick()
    expect(createMarkdownFile).not.toHaveBeenCalled()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))

    await vi.waitFor(() => {
      expect(createMarkdownFile).toHaveBeenCalledExactlyOnceWith(newPath, newSource)
      expect(store.currentDocument?.path).toBe(newPath)
      expect(row(folder)?.getAttribute('aria-expanded')).toBe('true')
      expect(row(newPath)?.getAttribute('aria-current')).toBe('page')
      expect(scroll.mock.contexts).toContain(row(newPath))
      expect(host.querySelector('.editor-mode-rich .cm-content[contenteditable="true"]')?.textContent).toContain('draft')
    })
  } finally {
    app.unmount()
    host.remove()
    vi.restoreAllMocks()
    localStorage.clear()
  }
})

it.each(['tree', 'list'] as const)('opens Markdown in the highlighted pane from the sidebar %s', async mode => {
  const root = 'E:/comparison-notes'
  const files = ['first.md', 'main.md', 'new.md', 'closed.md'].map(name => ({ path: `${root}/${name}`, name, isDirectory: false }))
  const [first, main, newFile, closed] = files
  vi.mocked(listFileSystemEntries).mockResolvedValue(files)
  vi.mocked(listDirectoryFiles).mockResolvedValue(files)
  vi.mocked(readMarkdownPath).mockResolvedValue('# Opened from disk')
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([
    { path: first.path, source: '# First comparison' },
    { path: main.path, source: '# Keep editing here' },
    { path: closed.path, source: '# Closed comparison' },
  ], { persist: false, activate: false })
  const closedId = store.documents.find(document => document.path === closed.path)!.id
  await store.closeDocument(closedId)
  await store.openDocument(store.documents.find(document => document.path === main.path)!.id)
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  const text = () => host.querySelector('.second-document-pane .reader-content')?.textContent
  const click = async (file: typeof main, label = `在对照栏打开 ${file.name}`) => {
    const button = await vi.waitFor(() => {
      const row = mode === 'tree'
        ? host.querySelector<HTMLButtonElement>(`[data-filesystem-path="${file.path}"]`)
        : host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)
      expect(row).not.toBeNull()
      return row!
    })
    button.click()
  }
  try {
    const toggle = await vi.waitFor(() => {
      const button = host.querySelector<HTMLButtonElement>('.dual-document-toggle')
      expect(button).not.toBeNull()
      return button!
    })
    toggle.click()
    await vi.waitFor(() => expect(text()).toContain('First comparison'))
    const targets = [...host.querySelectorAll<HTMLButtonElement>('.file-open-target button')]
    const [primaryTarget, comparisonTarget] = targets
    expect(comparisonTarget.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('.second-document-pane.is-file-open-target')).not.toBeNull()
    if (mode === 'list') host.querySelector<HTMLButtonElement>('[aria-label="切换到文档列表"]')!.click()
    await click(newFile)
    await vi.waitFor(() => expect(text()).toContain('Opened from disk'))
    expect(store.currentDocument?.path).toBe(main.path)
    expect(store.openDocuments.some(document => document.path === newFile.path)).toBe(true)

    await click(closed)
    await vi.waitFor(() => expect(text()).toContain('Closed comparison'))
    expect(store.openDocumentIds).toContain(closedId)
    expect(store.currentDocument?.path).toBe(main.path)

    primaryTarget.click()
    await vi.waitFor(() => expect(host.querySelector('.reader-column.is-file-open-target')).not.toBeNull())
    await click(first, `在主栏打开 ${first.name}`)
    await vi.waitFor(() => expect(store.currentDocument?.path).toBe(first.path))
    expect(text()).toContain('Closed comparison')

    host.querySelector('.second-document-viewport')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    await vi.waitFor(() => expect(comparisonTarget.getAttribute('aria-pressed')).toBe('true'))
    await click(main)
    await vi.waitFor(() => expect(text()).toContain('Keep editing here'))
    expect(store.currentDocument?.path).toBe(first.path)

    await click(first, `选中主文档 ${first.name}`)
    await vi.waitFor(() => expect(primaryTarget.getAttribute('aria-pressed')).toBe('true'))
    expect(text()).toContain('Keep editing here')
  } finally {
    app.unmount()
    host.remove()
    vi.mocked(listDirectoryFiles).mockResolvedValue([])
    localStorage.clear()
  }
})
