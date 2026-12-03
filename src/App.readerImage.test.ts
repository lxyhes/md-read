// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { createPinia } from 'pinia'
import { createApp, nextTick } from 'vue'
import App from './App.vue'
import * as fileService from './fileService'
import { parseMarkdown } from './parser'
import * as persistence from './persistence'
import { useReaderStore } from './stores/reader'

vi.mock('./startup', () => ({ startupStylesReady: Promise.resolve() }))

it('opens body images in the reader and shows a message if the image fails to load', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const cover = 'https://img-view-c-sz.drive.quark.cn/assets/preview?token=example&sp=100'
  const inline = 'blob:https://moyue.example/image'
  await store.addOpenedFiles([{
    path: 'course.md',
    source: `[image](${cover.replace('&', '\\&')})\n\n- 配图 ![示意图](${inline})`,
  }], { persist: false })

  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const coverPreview = await vi.waitFor(() => {
      const button = host.querySelector<HTMLButtonElement>('.image-region .markdown-image-preview')
      expect(button).not.toBeNull()
      return button!
    })
    expect(host.querySelector('.image-region-more')).toBeNull()
    coverPreview.click()
    await nextTick()
    const viewerImage = () => document.querySelector<HTMLImageElement>('.viewer-overlay .image-viewer img')
    expect(viewerImage()?.getAttribute('src')).toBe(cover)
    viewerImage()!.dispatchEvent(new Event('error'))
    await nextTick()
    expect(document.querySelector('.image-viewer [role="status"]')?.textContent).toContain('图片加载失败')

    document.querySelector<HTMLButtonElement>('.viewer-overlay button[aria-label="关闭查看器"]')!.click()
    await nextTick()
    host.querySelector<HTMLButtonElement>('button[aria-label="放大查看 示意图"]')!.click()
    await nextTick()
    expect(viewerImage()?.getAttribute('src')).toBe(inline)
    Object.defineProperties(viewerImage()!, { naturalWidth: { value: 640 }, naturalHeight: { value: 360 } })
    viewerImage()!.dispatchEvent(new Event('load'))
    await vi.waitFor(() => expect(document.querySelector('.viewer-header')?.textContent).toContain('640 × 360 像素'))
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})

it('restores and opens the same Obsidian images in both reader panes', async () => {
  const primary = parseMarkdown('primary.md', '# Primary')
  const path = 'E:/桌面/工作/对照文档.md'
  const images = ['Pasted image 20260713105544.png', 'Pasted image 20260713105614.png']
  const source = images.map(name => `![[${name}]]`).join('\n\n')
  const comparison = parseMarkdown(path, source, () => 'blob:expired-session')
  const urls = ['blob:restored-first', 'blob:restored-second']
  const snapshots = vi.spyOn(persistence, 'loadDocumentSnapshotsAsync').mockResolvedValue([primary, comparison])
  const saveSnapshot = vi.spyOn(persistence, 'saveDocumentSnapshot').mockResolvedValue()
  const readSource = vi.spyOn(fileService, 'readMarkdownPath').mockResolvedValue(source)
  const readAssets = vi.spyOn(fileService, 'createTauriAssetMap').mockResolvedValue(Object.fromEntries(images.map((name, index) => [`e:/桌面/工作/${name.toLowerCase()}`, urls[index]])))
  localStorage.setItem('moyue:reader-session', JSON.stringify({ currentDocumentId: primary.id, openDocumentIds: [primary.id, comparison.id] }))
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  const paneImages = (pane: string) => [...host.querySelectorAll<HTMLImageElement>(`${pane} .reader-markdown .image-region img`)]
  const imageUrls = (pane: string) => paneImages(pane).map(image => image.getAttribute('src'))
  const viewerUrl = () => document.querySelector('.viewer-overlay .image-viewer img')?.getAttribute('src')

  try {
    await vi.waitFor(() => expect(store.currentDocumentId).toBe(primary.id))
    expect(readAssets).not.toHaveBeenCalled()
    host.querySelector<HTMLButtonElement>('.dual-document-toggle')!.click()
    await vi.waitFor(() => expect(imageUrls('.second-document-pane')).toEqual(urls))
    expect(store.currentDocumentId).toBe(primary.id)
    expect(readAssets).toHaveBeenCalledExactlyOnceWith(path, expect.arrayContaining(images))
    paneImages('.second-document-pane')[0]!.click()
    await vi.waitFor(() => expect(viewerUrl()).toBe(urls[0]))
    document.querySelector<HTMLButtonElement>('.viewer-overlay button[aria-label="关闭查看器"]')!.click()
    await vi.waitFor(() => expect(viewerUrl()).toBeUndefined())

    host.querySelector<HTMLButtonElement>('.second-document-activate')!.click()
    await vi.waitFor(() => expect(imageUrls('.reader-column')).toEqual(urls))
    expect(readAssets).toHaveBeenCalledTimes(1)
    paneImages('.reader-column')[1]!.click()
    await vi.waitFor(() => expect(viewerUrl()).toBe(urls[1]))
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
    for (const mock of [snapshots, saveSnapshot, readSource, readAssets]) mock.mockRestore()
  }
})
