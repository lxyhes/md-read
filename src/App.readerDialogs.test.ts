// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPinia } from 'pinia'
import { createApp, nextTick } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import App from './App.vue'
import { activeAppDialog, confirmAppAction, resolveAppDialog } from './appDialog'
import { deleteSystemEntry, listFileSystemEntries, saveMarkdownFile } from './fileService'
import { useReaderStore } from './stores/reader'

vi.mock('./startup', () => ({ startupStylesReady: Promise.resolve() }))
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  isTauri: () => true,
  invoke: vi.fn(async (command, args) => {
    if (command === 'web_preview' && args.action === 'address') return 'https://example.com/current'
    if (command === 'tracked_directory') return args.path
    if (command === 'read_clipboard_rich_text') return { text: '# Clipboard note', html: '' }
    return []
  }),
}))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn().mockResolvedValue(() => {}) }))
vi.mock('@tauri-apps/plugin-sql', () => ({
  default: { load: vi.fn().mockResolvedValue({ select: vi.fn().mockResolvedValue([]), execute: vi.fn().mockResolvedValue({}) }) },
}))
vi.mock('./fileService', async importOriginal => ({
  ...await importOriginal<typeof import('./fileService')>(),
  deleteSystemEntry: vi.fn().mockResolvedValue({ removedImages: 0, failedImages: 0, imageCheckFailed: false }),
  listDirectoryFiles: vi.fn().mockResolvedValue([]),
  listFileSystemEntries: vi.fn().mockResolvedValue([]),
  saveMarkdownFile: vi.fn().mockImplementation(async (_source, suggestedPath) => `${suggestedPath}.md`),
  watchDirectoryPath: vi.fn(),
  watchMarkdownPath: vi.fn(),
}))

const path = 'E:/notes/test.md'
const folderPath = 'E:/notes/archive'
const fallbackDialog = '.reader-detail-modal.app-dialog-wrap[role="dialog"]'
let store: ReturnType<typeof useReaderStore>
let host: HTMLElement
let app: ReturnType<typeof createApp>

beforeEach(async () => {
  vi.mocked(listFileSystemEntries).mockImplementation(async directory => directory === 'E:/notes' ? [
    { path, name: 'test.md', isDirectory: false },
    { path: folderPath, name: 'archive', isDirectory: true },
  ] : [])
  const pinia = createPinia()
  store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path, source: '# Test' }], { persist: false })
  host = document.body.appendChild(document.createElement('div'))
  app = createApp(App).use(pinia)
  app.mount(host)
})

afterEach(() => {
  app.unmount()
  host.remove()
  vi.restoreAllMocks()
  vi.mocked(deleteSystemEntry).mockClear()
  vi.mocked(saveMarkdownFile).mockClear()
  localStorage.clear()
  resolveAppDialog(false)
})

function pressEnter(target: Element, options?: KeyboardEventInit) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...options }))
}

function findButton(selector: string, label: string) {
  return vi.waitFor(() => {
    const button = Array.from(document.querySelectorAll<HTMLButtonElement>(selector)).find(button => button.textContent?.trim() === label)
    expect(button).toBeDefined()
    return button!
  })
}

async function chooseFileMenuAction(label: string, entryPath = path) {
  const row = await vi.waitFor(() => {
    const element = host.querySelector(`[data-filesystem-path="${entryPath}"]`)
    expect(element).toBeTruthy()
    return element!
  })
  row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
  const action = await findButton('.file-context-menu button', label)
  action.click()
}

it('opens any ancestor as the tree root and expands the original folder', async () => {
  const drive = 'E:/'
  const notes = 'E:/notes'
  const listEntries = vi.mocked(listFileSystemEntries).getMockImplementation()!
  vi.mocked(listFileSystemEntries).mockImplementation(directory => directory === drive
    ? Promise.resolve([{ path: notes, name: 'notes', isDirectory: true }])
    : listEntries(directory))
  const root = () => host.querySelector('.filesystem-tree [data-filesystem-path]')?.getAttribute('data-filesystem-path')
  const ancestors = () => [...document.querySelectorAll<HTMLButtonElement>('.file-context-ancestor')]

  await chooseFileMenuAction('显示上级目录', folderPath)
  await vi.waitFor(() => expect(root()).toBe(notes))

  await chooseFileMenuAction('选择上级目录…', folderPath)
  await vi.waitFor(() => expect(ancestors().map(button => button.title)).toEqual([notes, drive]))
  expect(document.activeElement).toBe(ancestors()[0])
  ancestors()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  const picker = await findButton('.file-context-menu button', '选择上级目录…')
  expect(document.activeElement).toBe(picker)
  picker.click()
  await vi.waitFor(() => expect(ancestors()).toHaveLength(2))
  ancestors()[1].click()
  await vi.waitFor(() => {
    expect(root()).toBe(drive)
    expect(host.querySelector(`[data-filesystem-path="${folderPath}"]`)?.getAttribute('aria-expanded')).toBe('true')
  })

  await chooseFileMenuAction('选择上级目录…', folderPath)
  await vi.waitFor(() => expect(ancestors()).toHaveLength(2))
  ancestors()[0].click()
  await vi.waitFor(() => expect(root()).toBe(notes))
  expect(store.currentDocument?.path).toBe(path)
})

it.each([
  { entryPath: path, directory: 'E:/notes' },
  { entryPath: folderPath, directory: folderPath },
])('saves clipboard Markdown from the context menu in $directory', async ({ entryPath, directory }) => {
  await chooseFileMenuAction('粘贴并保存', entryPath)
  const suggestedPath = `${directory}/Clipboard note`
  await vi.waitFor(() => {
    expect(saveMarkdownFile).toHaveBeenCalledWith(expect.stringContaining('# Clipboard note'), suggestedPath)
    expect(store.currentDocument?.path).toBe(`${suggestedPath}.md`)
  })
})

it.each([
  { label: '从阅读空间移除', confirm: '确认移除', system: false },
  { label: '从系统删除…', confirm: '永久删除', system: true },
])('confirms $label using the WebView dialog fallback', async ({ label, confirm, system }) => {
  await chooseFileMenuAction(label)
  const confirmation = await findButton(`${fallbackDialog} button`, confirm)
  expect(store.documents.some(document => document.path === path)).toBe(true)
  expect(deleteSystemEntry).not.toHaveBeenCalled()
  pressEnter(confirmation.closest('[role="dialog"]')!)
  if (system) {
    await nextTick()
    expect(deleteSystemEntry).not.toHaveBeenCalled()
    confirmation.click()
  }

  await vi.waitFor(() => expect(store.documents.some(document => document.path === path)).toBe(false))
  if (system) expect(deleteSystemEntry).toHaveBeenCalledExactlyOnceWith(path, false, false, expect.any(Array), 'E:/notes')
  else expect(deleteSystemEntry).not.toHaveBeenCalled()
})

it('opens file properties using the WebView dialog fallback', async () => {
  await chooseFileMenuAction('属性')
  const close = await findButton(`${fallbackDialog} button`, '关闭')
  const dialog = close.closest('[role="dialog"]')!
  expect(dialog.textContent).toContain(path)
  pressEnter(dialog)
  await vi.waitFor(() => expect(dialog.textContent).not.toContain(path))
})

it('opens word count using the WebView dialog fallback', async () => {
  const more = await findButton('button[aria-label="更多文档操作"]', '更多')
  more.click()
  const action = await findButton('button', '字数统计')
  action.click()
  const done = await findButton(`${fallbackDialog} button`, '完成')
  const dialog = done.closest('[role="dialog"]')!
  expect(dialog.textContent).toContain('正文字符')
  pressEnter(dialog)
  await vi.waitFor(() => expect((dialog as HTMLElement).style.display).toBe('none'))
})

it('opens blank tabs directly and navigates in the focused tab', async () => {
  const open = await findButton('button', '打开网页')
  open.click()
  const active = () => host.querySelector('.web-tab-title[aria-pressed="true"]')
  await vi.waitFor(() => expect(active()?.textContent).toBe('新标签页'))
  expect(document.activeElement).toBe(host.querySelector('.web-preview-address input'))
  host.querySelector<HTMLButtonElement>('[aria-label="新建网页标签"]')!.click()
  await vi.waitFor(() => expect(host.querySelectorAll('.web-tab-title')).toHaveLength(2))
  const input = host.querySelectorAll<HTMLInputElement>('.web-preview-address input')[1]!
  expect(document.activeElement).toBe(input)
  expect(invoke).not.toHaveBeenCalledWith('web_preview', expect.objectContaining({ action: 'open' }))
  input.value = 'example.com'
  input.dispatchEvent(new Event('input'))
  input.form!.dispatchEvent(new Event('submit', { cancelable: true }))
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('web_preview', expect.objectContaining({
    action: 'open', session: 'web-2', url: 'https://example.com/',
  })))
  expect(active()?.textContent).toBe('example.com')
  const external = host.querySelectorAll<HTMLButtonElement>('[aria-label="在外部浏览器打开"]')
  expect(external[0]?.disabled).toBe(true)
  external[1]!.click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('open_external_url', { url: 'https://example.com/current' }))
  expect(host.querySelectorAll('.web-tab-title')).toHaveLength(2)
})

it('keeps resource tabs open when switching tabs and opening an AI session', async () => {
  const aiMenu = await findButton('button', '打开 AI')
  const resourcesMenu = await findButton('button', 'AI 工具与资讯')
  expect(aiMenu.nextElementSibling).toBe(resourcesMenu)

  const resources = [
    ['AI 工具集', 'https://ai-bot.cn/', 'ai-bot'],
    ['Toolify 工具导航', 'https://www.toolify.ai/zh/category', 'toolify'],
    ['每日 AI 资讯', 'https://ai-bot.cn/daily-ai-news/', 'ai-bot'],
    ['AIHOT', 'https://aihot.news/', 'aihot'],
    ['机器之心', 'https://www.jiqizhixin.com/', 'jiqizhixin'],
    ['Hugging Face Spaces', 'https://huggingface.co/spaces', 'hugging-face'],
    ['量子位', 'https://www.qbitai.com/', 'qbitai'],
    ['GitHub 热门项目', 'https://github.com/trending', 'github'],
    ['HelloGitHub', 'https://hellogithub.com/', 'hellogithub'],
    ['开源中国', 'https://www.oschina.net/', 'oschina'],
    ['MDN Web 文档', 'https://developer.mozilla.org/zh-CN/', 'mdn'],
    ['Can I use 兼容性', 'https://caniuse.com/', 'caniuse'],
    ['PageSpeed Insights', 'https://pagespeed.web.dev/', 'pagespeed'],
    ['web.dev', 'https://web.dev/', 'web-dev'],
    ['Iconify 图标库', 'https://icon-sets.iconify.design/', 'iconify'],
    ['B 站排行榜', 'https://www.bilibili.com/v/popular/rank', 'bilibili'],
    ['Google Trends', 'https://trends.google.com/trending', 'google-trends'],
    ['36氪', 'https://www.36kr.com/', 'kr36'],
    ['抖音热点榜', 'https://www.douyin.com/share/billboard', 'douyin'],
    ['TikTok Top Ads', 'https://ads.tiktok.com/business/creativecenter/inspiration/topads/pc/en', 'tiktok'],
    ['Awwwards', 'https://www.awwwards.com/websites/', 'awwwards'],
    ['Behance 平面设计精选', 'https://www.behance.net/galleries/Graphic-Design', 'behance'],
  ]
  const categoryStarts: Record<string, string> = {
    'AI 工具集': 'AI 资源',
    'GitHub 热门项目': '网站开发',
    'B 站排行榜': '内容趋势',
    Awwwards: '设计灵感',
  }
  for (const [index, [name, url, logo]] of resources.entries()) {
    resourcesMenu.click()
    const categoryName = categoryStarts[name]
    if (categoryName) {
      const category = await findButton('.web-resource-category', categoryName)
      category.click()
      await vi.waitFor(() => expect(category.getAttribute('aria-pressed')).toBe('true'))
      expect(resourcesMenu.getAttribute('aria-expanded')).toBe('true')
    }
    const resource = await findButton('.web-site-option', name)
    expect(resource.closest('.reader-main-column')).toBe(resourcesMenu.closest('.reader-main-column'))
    expect(resource.querySelector('img')?.getAttribute('src')).toContain(`/web-sites/${logo}.png`)
    resource.click()
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('web_preview', expect.objectContaining({
      action: 'open', session: `web-${index + 1}`, url,
    })))
  }
  const browserTabs = '[aria-label="浏览器标签"]'
  expect(host.querySelectorAll(`${browserTabs} button[aria-pressed]`)).toHaveLength(resources.length)
  expect(invoke).toHaveBeenCalledWith('web_preview', expect.objectContaining({ action: 'park', session: 'web-1' }))
  expect(invoke).not.toHaveBeenCalledWith('web_preview', expect.objectContaining({ action: 'close', session: 'web-1' }))

  const firstTab = await findButton(`${browserTabs} button`, 'AI 工具集')
  firstTab.click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('web_preview', expect.objectContaining({
    action: 'resume', session: 'web-1', url: 'https://ai-bot.cn/',
  })))
  expect(firstTab.getAttribute('aria-pressed')).toBe('true')

  // A transient zero-size layout must not reach the native bounds validator.
  const beforeResize = vi.mocked(invoke).mock.calls.length
  window.dispatchEvent(new Event('resize'))
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(vi.mocked(invoke).mock.calls.slice(beforeResize).filter(([command, args]) =>
    command === 'web_preview' && ['resize', 'close'].includes(String((args as { action: string }).action))
  )).toEqual([])

  host.querySelector<HTMLButtonElement>(`${browserTabs} button[aria-label="关闭 AI 工具集"]`)!.click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('web_preview', expect.objectContaining({ action: 'close', session: 'web-1' })))
  const nextTab = await findButton(`${browserTabs} button`, 'Toolify 工具导航')
  expect(nextTab.getAttribute('aria-pressed')).toBe('true')

  aiMenu.click()
  const domestic = await findButton('.web-resource-category', '国内 AI')
  expect(domestic.getAttribute('aria-pressed')).toBe('true')
  const deepseek = await findButton('.web-site-option', 'DeepSeek')
  expect(deepseek.closest('.reader-main-column')).toBe(aiMenu.closest('.reader-main-column'))
  expect(document.querySelector('.web-resource-grid')?.textContent).not.toContain('ChatGPT')
  const international = await findButton('.web-resource-category', '国外 AI')
  international.click()
  await vi.waitFor(() => expect(international.getAttribute('aria-pressed')).toBe('true'))
  expect(aiMenu.getAttribute('aria-expanded')).toBe('true')
  const foreignModels = ['ChatGPT', 'Claude', 'Gemini', 'Perplexity']
  const buttons = await Promise.all(foreignModels.map(name => findButton('.web-site-option', name)))
  for (const [index, button] of buttons.entries()) {
    expect(button.querySelector('img')?.getAttribute('src')).toContain(`${foreignModels[index].toLowerCase()}.png`)
  }
  const [chatgpt] = buttons
  chatgpt.click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('web_preview', expect.objectContaining({
    action: 'resume', session: 'chatgpt', url: 'https://chatgpt.com/',
  })))
  expect(host.querySelectorAll(`${browserTabs} button[aria-pressed]`)).toHaveLength(resources.length - 1)
  aiMenu.click()
  await vi.waitFor(() => expect(document.querySelector('.web-site-option[title="ChatGPT"] .web-site-status')?.textContent).toBe('已打开'))
})

it('accepts Enter as the default for a regular confirmation and preserves focused button behavior', async () => {
  const result = confirmAppAction({ title: '创建空 Markdown 文件？', confirmLabel: '创建' })
  const cancel = await findButton('.app-dialog-wrap button', '取消')
  const dialog = cancel.closest('[role="dialog"]')!
  pressEnter(cancel)
  pressEnter(dialog, { repeat: true })
  expect(activeAppDialog.value?.title).toBe('创建空 Markdown 文件？')
  pressEnter(dialog)
  await expect(result).resolves.toBe(true)
})

it('saves AI settings with Enter in the service address field', async () => {
  const settings = await findButton('button[aria-label="设置"]', '设置')
  settings.click()
  const address = await vi.waitFor(() => {
    const input = host.querySelector<HTMLInputElement>('.ai-settings-card input[placeholder="http://127.0.0.1:11434"]')
    expect(input).not.toBeNull()
    return input!
  })
  address.value = 'http://127.0.0.1:11435'
  address.dispatchEvent(new Event('input', { bubbles: true }))
  pressEnter(address)
  await vi.waitFor(() => expect(host.querySelector('.ai-settings-card [role="status"]')?.textContent).toBe('AI 服务配置已保存'))
})
