// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { createPinia } from 'pinia'
import { createApp } from 'vue'
import App from './App.vue'
import * as fileService from './fileService'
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
vi.mock('./components/MarkdownEditor.vue', () => ({
  __esModule: true,
  default: {
    props: ['modelValue'],
    methods: {
      focus() {},
      setSelectionRange(this: { $el: HTMLTextAreaElement }, start: number, end: number) { this.$el.setSelectionRange(start, end) },
    },
    template: '<textarea data-test="editor" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
}))

const sourceWithRemote = '# 标题\n\n![外链](https://example.com/a.jpg)'
const sourceWithLocalized = '# 标题\n\n![外链](./.moyue-assets/download-1.jpg)'

vi.spyOn(fileService, 'readMarkdownPath').mockImplementation(async (path: string) => path.includes('local') ? '# 标题\n\n![本地](./images/a.jpg)' : sourceWithRemote)
vi.spyOn(fileService, 'writeMarkdownFile').mockResolvedValue()
vi.spyOn(fileService, 'downloadMarkdownImages').mockResolvedValue({ source: sourceWithLocalized, count: 1, failed: 0 })

let unmount = () => {}
afterEach(() => {
  unmount()
  document.body.innerHTML = ''
  localStorage.clear()
})

async function mountWithSource(path: string) {
  for (const spy of [fileService.writeMarkdownFile, fileService.downloadMarkdownImages, fileService.readMarkdownPath]) {
    vi.mocked(spy).mockClear()
  }
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path, source: sourceWithRemote }], { persist: false, localizeImages: false })
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  unmount = () => app.unmount()
  const button = (label: string) => [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === label)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  await vi.waitFor(() => expect(button('编辑')).toBeDefined())
  button('编辑')!.click()
  await vi.waitFor(() => expect(host.querySelector('.editor-menu-bar')).not.toBeNull())
  const download = () => host.querySelector<HTMLButtonElement>('.editor-download-images-trigger')
  return { host, button, download }
}

it('shows a top-level download action enabled only when the document has external image links', async () => {
  const remote = await mountWithSource('C:/notes/remote.md')
  expect(remote.download()).not.toBeNull()
  expect(remote.download()!.disabled).toBe(false)
  expect(remote.download()!.textContent).toContain('下载外链图片')

  unmount()
  unmount = () => {}
  document.body.innerHTML = ''
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path: 'C:/notes/local.md', source: '# 标题\n\n![本地](./images/a.jpg)' }], { persist: false, localizeImages: false })
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  unmount = () => app.unmount()
  await vi.waitFor(() => expect([...host.querySelectorAll('button')].some(item => item.textContent?.trim() === '编辑')).toBe(true))
  ;[...host.querySelectorAll('button')].find(item => item.textContent?.trim() === '编辑')!.click()
  await vi.waitFor(() => expect(host.querySelector('.editor-download-images-trigger')).not.toBeNull())
  expect(host.querySelector<HTMLButtonElement>('.editor-download-images-trigger')!.disabled).toBe(true)
})

it('asks to save when exiting the editor after using the download action', async () => {
  const { host, button, download } = await mountWithSource('C:/notes/remote.md')

  download()!.click()
  await vi.waitFor(() => expect(fileService.downloadMarkdownImages).toHaveBeenCalled())
  await vi.waitFor(() => expect(host.querySelector<HTMLTextAreaElement>('[data-test="editor"]')?.value).toContain('.moyue-assets'))

  button('返回阅读')!.click()
  await vi.waitFor(() => expect(document.querySelector('.app-dialog-choices')).not.toBeNull())
  expect(document.body.textContent).toContain('下载的外链图片尚未保存')
  const choices = [...document.querySelectorAll<HTMLButtonElement>('.app-dialog-choices button')].map(item => item.textContent?.trim())
  expect(choices).toEqual(['保存并退出', '不保存退出', '取消'])
  expect(host.querySelector('.editor-menu-bar')).not.toBeNull()

  const choiceButton = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.app-dialog-choices button')].find(item => item.textContent?.trim() === label)
  choiceButton('保存并退出')!.click()
  await vi.waitFor(() => expect(fileService.writeMarkdownFile).toHaveBeenCalledWith('C:/notes/remote.md', sourceWithLocalized, expect.any(String)))
  await vi.waitFor(() => expect(host.querySelector('.editor-menu-bar')).toBeNull())
})

it('keeps editing when the save prompt is cancelled', async () => {
  const { host, button, download } = await mountWithSource('C:/notes/remote.md')
  download()!.click()
  await vi.waitFor(() => expect(fileService.downloadMarkdownImages).toHaveBeenCalled())
  button('返回阅读')!.click()
  await vi.waitFor(() => expect(document.querySelector('.app-dialog-choices')).not.toBeNull())
  const cancel = [...document.querySelectorAll<HTMLButtonElement>('.app-dialog-choices button')].find(item => item.textContent?.trim() === '取消')
  cancel!.click()
  await vi.waitFor(() => expect(document.querySelector('.app-dialog-choices')).toBeNull())
  expect(host.querySelector('.editor-menu-bar')).not.toBeNull()
  expect(fileService.writeMarkdownFile).not.toHaveBeenCalled()
})
