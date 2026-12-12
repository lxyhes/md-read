import { afterEach, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { readDir, readFile, readTextFile, stat, writeFile, writeTextFile } from '@tauri-apps/plugin-fs'
import { cleanupEditorAssets, copyMarkdownPath, createMarkdownFile, renameMarkdownAsset, renameMarkdownPath } from './fileService'
import { editImageReferences } from './markdown/editorImages'
import { createProgressWriter } from './readingProgress'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => true }))
vi.mock('@tauri-apps/plugin-fs', () => ({
  stat: vi.fn(), readFile: vi.fn(), writeFile: vi.fn(), writeTextFile: vi.fn(), readTextFile: vi.fn(), readDir: vi.fn(),
}))

afterEach(() => { vi.useRealTimers(); vi.resetAllMocks() })

it('uses exclusive creation and refuses replacement even when a destination is missing from the sidebar', async () => {
  vi.mocked(writeTextFile).mockRejectedValueOnce(new Error('exists'))
  await expect(createMarkdownFile('/notes/b.md', 'new')).rejects.toThrow('exists')
  expect(writeTextFile).toHaveBeenCalledWith('/notes/b.md', 'new', { createNew: true })
  const bytes = new Uint8Array([4, 5])
  vi.mocked(readFile).mockResolvedValue(bytes)
  await copyMarkdownPath('/notes/a.md', '/notes/b.md')
  expect(writeFile).toHaveBeenCalledWith('/notes/b.md', bytes, { createNew: true })
  vi.mocked(invoke).mockRejectedValueOnce(new Error('exists'))
  await expect(renameMarkdownPath('/notes/a.md', '/notes/b.md')).rejects.toThrow('exists')
  expect(invoke).toHaveBeenCalledWith('move_path_without_overwrite', { path: '/notes/a.md', nextPath: '/notes/b.md' })
})

it('edits only inline images, preserving link titles, surrounding whitespace and code', () => {
  const url = '.moyue-assets/a.png'
  const rest = '\n\n' + url + ' [link](' + url + ') `![example](' + url + ')`\n\n~~~\n![demo](' + url + ')\n~~~'
  const source = '![A](<' + url + '> "caption")' + rest
  expect(editImageReferences(source, url, 'b.png')).toBe('![A](<b.png> "caption")' + rest)
  expect(editImageReferences(source, url)).toBe(rest)
})

it('keeps nested image paths and leaves shared originals alone', async () => {
  const path = '/notes/a.md'
  const url = '.moyue-assets/sub/a.png'
  vi.mocked(readFile).mockResolvedValue(new Uint8Array([1]))
  expect(await renameMarkdownAsset(path, url, 'b (1).png')).toBe('.moyue-assets/sub/b%20%281%29.png')
  expect(writeFile).toHaveBeenCalledWith('/notes/.moyue-assets/sub/b (1).png', expect.any(Uint8Array), { createNew: true })
  vi.mocked(readDir).mockResolvedValue([{ name: 'b.md', isDirectory: false, isFile: true, isSymlink: false }])
  vi.mocked(readTextFile).mockResolvedValue('![shared](' + url + ')')
  expect(await cleanupEditorAssets(path, [url], [])).toBe(0)
  expect(invoke).not.toHaveBeenCalled()
  vi.mocked(readTextFile).mockResolvedValue('# Empty')
  expect(await cleanupEditorAssets(path, [url], [])).toBe(1)
  expect(invoke).toHaveBeenCalledWith('remove_managed_asset', { markdownPath: path, assetPath: '/notes/.moyue-assets/sub/a.png' })
})

it('flushes the last position for each document on a rapid switch and exit', async () => {
  vi.useFakeTimers()
  const write = vi.fn(async () => {})
  const writer = createProgressWriter(write)
  const first = { documentId: 'a', scrollPercent: 0.2, regionId: null, headingId: null }
  writer.schedule(first)
  writer.schedule({ ...first, scrollPercent: 0.8 })
  writer.schedule({ ...first, documentId: 'b' })
  await writer.flush()
  await vi.runAllTimersAsync()
  expect(write.mock.calls).toEqual([[{ ...first, scrollPercent: 0.8 }], [{ ...first, documentId: 'b' }]])
})

it('preserves a shared file referenced from a neighboring folder and fails closed on unreadable directories', async () => {
  const path = '/notes/a/doc.md'
  const url = '.moyue-assets/封面.png'
  vi.mocked(readDir).mockResolvedValueOnce([{ name: 'b', isDirectory: true, isFile: false, isSymlink: false }])
    .mockResolvedValueOnce([{ name: 'ref.md', isDirectory: false, isFile: true, isSymlink: false }])
  vi.mocked(readTextFile).mockResolvedValue('![封面](../a/.moyue-assets/%E5%B0%81%E9%9D%A2.png)')
  expect(await cleanupEditorAssets(path, [url], [], '/notes')).toBe(0)
  expect(readTextFile).toHaveBeenCalledWith('/notes/b/ref.md')
  vi.mocked(readDir).mockRejectedValueOnce(new Error('unreadable'))
  await expect(cleanupEditorAssets(path, [url], [], '/notes')).rejects.toThrow('unreadable')
  expect(invoke).not.toHaveBeenCalled()
})

it('releases a replaced blob only after its final shared reference is gone', async () => {
  const { createDocumentAssets } = await import('./documentAssets')
  const assets = createDocumentAssets()
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  try {
    assets.set('a', { cover: 'blob:old', alias: 'blob:old' })
    assets.set('b', { cover: 'blob:old' })
    assets.set('a', { cover: 'blob:new' })
    expect(revoke).not.toHaveBeenCalled()
    assets.delete('b')
    expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:old')
    assets.clear()
    expect(revoke).toHaveBeenLastCalledWith('blob:new')
  } finally { revoke.mockRestore() }
})

it('leaves a companion directory in place if another workspace document references it', async () => {
  vi.mocked(stat).mockResolvedValueOnce({ isDirectory: true } as Awaited<ReturnType<typeof stat>>)
    .mockRejectedValue(new Error('missing'))
  vi.mocked(readTextFile).mockResolvedValue('![image](.moyue-assets/a-media/p.png)')
  const other = { path: '/notes/archive/b.md', source: '![shared](../.moyue-assets/a-media/p.png)' }
  await renameMarkdownPath('/notes/a.md', '/notes/new.md', '/notes', [other])
  expect(invoke).toHaveBeenCalledExactlyOnceWith('move_path_without_overwrite', { path: '/notes/a.md', nextPath: '/notes/new.md' })
})

it('rolls back the companion directory if a concurrent Markdown edit prevents the rewrite', async () => {
  vi.mocked(stat).mockResolvedValueOnce({ isDirectory: true } as Awaited<ReturnType<typeof stat>>)
    .mockRejectedValue(new Error('missing'))
  vi.mocked(readDir).mockResolvedValue([])
  const source = '![image](.moyue-assets/a-media/p.png "title")'
  vi.mocked(readTextFile).mockResolvedValue(source)
  vi.mocked(invoke).mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('changed'))
  const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    await renameMarkdownPath('/notes/a.md', '/notes/new.md')
    expect(invoke).toHaveBeenNthCalledWith(3, 'write_markdown_checked', {
      path: '/notes/new.md', expectedSource: source, source: source.replace('a-media', 'new-media'),
    })
    expect(invoke).toHaveBeenLastCalledWith('move_path_without_overwrite', {
      path: '/notes/.moyue-assets/new-media', nextPath: '/notes/.moyue-assets/a-media',
    })
  } finally { log.mockRestore() }
})
