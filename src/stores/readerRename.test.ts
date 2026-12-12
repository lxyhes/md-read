import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { parseMarkdown } from '../parser'
import * as parser from '../parser'
import { useReaderStore } from './reader'
import { persistRenamedDocument, saveDocument, deleteDocument, loadAnnotations, loadDocumentSnapshots, loadDocumentSnapshotsAsync, saveDocumentSnapshot, getProgress } from '../persistence'
import { createRemoteAssetMap, createTauriAssetMap, readMarkdownPath } from '../fileService'
import type { ReadingProgress } from '../types'

vi.mock('../persistence', () => ({
  persistRenamedDocument: vi.fn(), deleteAnnotation: vi.fn(), deleteDocument: vi.fn(), getLocalProgress: vi.fn(),
  getProgress: vi.fn(), recoverAnnotations: vi.fn(async () => []), loadAnnotations: vi.fn(() => []), loadDocumentSnapshots: vi.fn(() => []), loadDocumentSnapshotsAsync: vi.fn(async () => []),
  saveAnnotation: vi.fn(), saveDocument: vi.fn(), saveDocumentSnapshot: vi.fn(), saveProgress: vi.fn(),
}))
vi.mock('../fileService', () => ({
  authorizeMarkdownAssets: vi.fn(), createRemoteAssetMap: vi.fn(), createTauriAssetMap: vi.fn(),
  readMarkdownPath: vi.fn(),
  openMarkdownFile: vi.fn(), openMarkdownFolder: vi.fn(), resolveMarkdownAssetUrl: (path: string, url: string, assets?: Record<string, string>) => resolveAssetUrl(path, url, assets),
}))

const resolveAssetUrl = vi.hoisted(() => vi.fn((_path: string, url: string, assets?: Record<string, string>) => assets?.[url] ?? url))

beforeEach(() => {
  vi.resetAllMocks()
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  })
  vi.mocked(getProgress).mockResolvedValue(null)
  vi.mocked(saveDocument).mockResolvedValue()
  vi.mocked(loadAnnotations).mockReturnValue([])
  resolveAssetUrl.mockImplementation((_path, url, assets) => assets?.[url] ?? url)
  setActivePinia(createPinia())
})

it('resolves a local video on import even without any images', async () => {
  const store = useReaderStore()
  resolveAssetUrl.mockImplementation((_path, url) => `http://asset.localhost/${url}`)
  await store.addOpenedFiles([{
    path: 'C:/notes/video.md',
    source: '[视频](./clip.mp4 "track=./captions.vtt")',
  }], { persist: false, localizeImages: false })

  const video = store.currentDocument?.regions[0]
  expect(video?.type).toBe('video')
  expect(video?.html).toContain('src="http://asset.localhost/./clip.mp4"')
  expect(video?.html).toContain('src="http://asset.localhost/./captions.vtt"')
})

it('keeps the old page visible until the next document and its reading position are ready', async () => {
  const store = useReaderStore()
  await store.addOpenedFiles([
    { path: 'next.md', source: '# Next' },
    { path: 'current.md', source: '# Current' },
  ], { persist: false })
  const next = store.documents.find(document => document.path === 'next.md')!
  const heading = next.headings[0]!
  const saved = { documentId: next.id, headingId: heading.id, regionId: heading.regionId, scrollPercent: 0.6, readingTime: 20, updatedAt: 1 }
  let finishProgress!: (progress: ReadingProgress) => void
  vi.mocked(getProgress).mockReturnValueOnce(new Promise(resolve => { finishProgress = resolve }))
  store.setMode('focus')

  const opening = store.openDocument(next.id, { preserveFocus: true })
  expect(store.currentDocument?.path).toBe('current.md')
  finishProgress(saved)
  await opening

  expect(store.currentDocumentId).toBe(next.id)
  expect(store.progress[next.id]).toEqual(saved)
  expect(store.focusedRegionId).toBe(heading.regionId)
  expect(store.mode).toBe('focus')
})

it('keeps the latest selection when an earlier progress read finishes late', async () => {
  const store = useReaderStore()
  await store.addOpenedFiles([
    { path: 'slow.md', source: '# Slow' },
    { path: 'latest.md', source: '# Latest' },
  ], { persist: false })
  const slow = store.documents.find(document => document.path === 'slow.md')!
  const latestId = store.currentDocumentId!
  let finishProgress!: (progress: ReadingProgress | null) => void
  vi.mocked(getProgress).mockReturnValueOnce(new Promise(resolve => { finishProgress = resolve }))

  const opening = store.openDocument(slow.id)
  await store.openDocument(latestId)
  finishProgress(null)
  await opening

  expect(store.currentDocumentId).toBe(latestId)
})

describe('path-only document rename', () => {
  it('keeps browser image assets available to the editor through rename and clears them on removal', async () => {
    const store = useReaderStore()
    await store.addOpenedFiles([{ path: 'photo.md', source: '![image](cover.png)', assets: { 'cover.png': 'blob:cover' } }])
    const id = store.currentDocumentId!
    expect(store.getDocumentAssets(id)['cover.png']).toBe('blob:cover')
    const renamed = await store.renameDocument(id, 'renamed.md')
    expect(store.getDocumentAssets(id)).toEqual({})
    expect(store.getDocumentAssets(renamed!.id)['cover.png']).toBe('blob:cover')
    await store.removeDocument(renamed!.id)
    expect(store.getDocumentAssets(renamed!.id)).toEqual({})
  })

  it('updates all paths and the current tab before a failed database write settles', async () => {
    const store = useReaderStore()
    const first = parseMarkdown('C:/旧目录/first.md', '# First\n\n![image](https://mmbiz.qpic.cn/example)')
    const current = parseMarkdown('C:/旧目录/current.md', '# Current')
    store.documents = [first, current]
    store.openDocumentIds = [first.id, current.id]
    store.currentDocumentId = current.id
    let rejectWrite!: (error: Error) => void
    vi.mocked(persistRenamedDocument).mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectWrite = reject }))

    const results = Promise.allSettled([
      store.renameDocument(first.id, 'C:/新目录/first.md'),
      store.renameDocument(current.id, 'C:/新目录/current.md'),
    ])

    expect(store.documents.map(item => item.path)).toEqual(['C:/新目录/first.md', 'C:/新目录/current.md'])
    expect(store.currentDocument?.path).toBe('C:/新目录/current.md')
    expect(store.openDocuments).toHaveLength(2)
    expect(createRemoteAssetMap).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(rejectWrite).toBeTypeOf('function'))
    rejectWrite(new Error('database unavailable'))
    expect((await results).map(item => item.status)).toEqual(['rejected', 'fulfilled'])
    expect(deleteDocument).not.toHaveBeenCalledWith(first.id)
  })

  it('does not delete the saved document when its path is unchanged', async () => {
    const store = useReaderStore()
    const current = parseMarkdown('C:/目录/current.md', '# Current')
    store.documents = [current]
    store.currentDocumentId = current.id
    await store.renameDocument(current.id, current.path)
    expect(deleteDocument).not.toHaveBeenCalled()
  })

  it('keeps reading references and loaded image blobs after a directory rename', async () => {
    const store = useReaderStore()
    const current = parseMarkdown('C:/旧目录/current.md', '# Current\n\n![image](https://mmbiz.qpic.cn/example)', () => 'blob:cached-image')
    store.documents = [current]
    store.currentDocumentId = current.id
    store.activeRegionId = current.regions[0]!.id
    store.focusedRegionId = current.regions[0]!.id
    store.activeHeadingId = current.headings[0]!.id
    store.progress[current.id] = { documentId: current.id, regionId: current.regions[0]!.id, headingId: current.headings[0]!.id, scrollPercent: 42, readingTime: 10, updatedAt: 1 }
    vi.mocked(loadAnnotations).mockReturnValue([{ id: 'annotation', documentId: current.id, regionId: current.regions[0]!.id, selectedText: 'Current', color: 'yellow', note: '', createdAt: 1 }])

    const renamed = await store.renameDocument(current.id, 'C:/新目录/current.md')
    expect(store.activeRegionId).toBe(renamed!.regions[0]!.id)
    expect(store.focusedRegionId).toBe(renamed!.regions[0]!.id)
    expect(store.activeHeadingId).toBe(renamed!.headings[0]!.id)
    expect(store.progress[renamed!.id]?.regionId).toBe(renamed!.regions[0]!.id)
    expect(store.progress[renamed!.id]?.scrollPercent).toBe(42)
    expect(store.annotations[0]?.regionId).toBe(renamed!.regions[0]!.id)
    expect(renamed!.regions[1]!.metadata?.url).toBe('blob:cached-image')
  })
})


describe('restoring saved reader documents', () => {
  it('publishes imports in order using the last version of each document', async () => {
    const store = useReaderStore()
    const batch = Array.from({ length: 32 }, (_, index) => ({ path: `note-${index}.md`, source: '# Note' }))
    const replacement = { ...batch[0], source: '# Updated' }
    await store.addOpenedFiles([...batch, replacement, batch[31]], { persist: false })
    expect(store.documents.map(item => item.path)).toEqual([...batch.slice(1, 31), replacement, batch[31]].map(item => item.path))
    expect(store.documents.find(item => item.path === replacement.path)?.source).toBe(replacement.source)
    expect(store.currentDocument?.path).toBe(batch[31].path)
  })

  it('keeps a reload made while an import batch is waiting for persistence', async () => {
    const store = useReaderStore()
    const first = { path: 'first.md', source: '# Before' }
    let resume!: () => void
    vi.mocked(saveDocument).mockImplementationOnce(() => new Promise(resolve => { resume = resolve }))
    const importing = store.addOpenedFiles([first, { path: 'second.md', source: '# Second' }])
    try {
      await vi.waitFor(() => expect(resume).toBeTypeOf('function'))
      await store.reloadDocument({ ...first, source: '# Latest' })
    } finally {
      resume?.()
      await importing
    }
    expect(store.documents.find(item => item.path === first.path)?.source).toBe('# Latest')
  })

  it('keeps cleared recent entries hidden across restoration and shows them when reopened', async () => {
    vi.stubGlobal('document', {
      documentElement: { style: { setProperty: vi.fn() } },
      getElementById: () => ({ textContent: '' }),
    })
    const first = parseMarkdown('first.md', '# First')
    const second = parseMarkdown('second.md', '# Second')
    const store = useReaderStore()
    store.documents = [first, second]
    await store.openDocument(first.id)
    store.removeRecentDocuments([first.id])
    expect(store.recentDocuments.map(item => item.id)).toEqual([second.id])
    store.removeRecentDocuments([second.id])
    expect(store.recentDocuments).toEqual([])
    expect(store.currentDocument?.id).toBe(first.id)
    expect(deleteDocument).not.toHaveBeenCalled()

    vi.mocked(loadDocumentSnapshotsAsync).mockResolvedValue([first, second])
    const restored = useReaderStore(createPinia())
    await restored.bootstrap()
    expect(restored.recentDocuments).toEqual([])
    expect(restored.currentDocument?.id).toBe(first.id)
    await restored.openDocument(first.id)
    expect(restored.recentDocuments.map(item => item.id)).toEqual([first.id])
    await restored.addOpenedFiles([first, second])
    expect(restored.recentDocuments.map(item => item.id)).toEqual([first.id, second.id])
  })

  it('opens a dragged document even when persistence hits a storage quota', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.mocked(saveDocumentSnapshot).mockRejectedValueOnce(new Error('quota exceeded'))
    try {
      const store = useReaderStore()
      await expect(store.addOpenedFiles([{ path: 'dropped.md', source: '# Dropped' }])).resolves.toBe(1)
      expect(store.currentDocument?.path).toBe('dropped.md')
    } finally {
      warn.mockRestore()
    }
  })

  it('defers parsing inactive snapshots until their content is requested', async () => {
    vi.stubGlobal('document', {
      documentElement: { style: { setProperty: vi.fn() } },
      getElementById: () => ({ textContent: '' }),
    })
    const snapshots = ['First', 'Second'].map(title => ({
      ...parseMarkdown(`${title}.md`, `# ${title}\n\nText`), regions: [], headings: [],
    }))
    vi.mocked(loadDocumentSnapshotsAsync).mockResolvedValue(snapshots)
    const parse = vi.spyOn(parser, 'parseMarkdown')
    try {
      const store = useReaderStore()
      await store.bootstrap()
      expect(parse.mock.calls.map(([path]) => path)).toEqual(['First.md'])
      expect(store.currentDocument?.regions).toHaveLength(2)
      expect(store.documents.find(document => document.path === 'Second.md')?.regions).toHaveLength(2)
      expect(store.documents.find(document => document.path === 'Second.md')?.headings).toHaveLength(1)
      expect(parse.mock.calls.map(([path]) => path)).toEqual(['First.md', 'Second.md'])
    } finally {
      parse.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  it('rebuilds stale HTML and image URLs before displaying each restored tab', async () => {
    vi.stubGlobal('document', {
      documentElement: { style: { setProperty: vi.fn() } },
      getElementById: () => ({ textContent: '' }),
    })
    const first = parseMarkdown('first.md', '# First\n\n| Label | Value |\n| --- | --- |\n| Direction | **Software** |')
    first.regions[1]!.html = '<table>HTML 已隐藏</table>'
    const imageUrl = 'https://example.com/image.png'
    const second = parseMarkdown('second.md', `# Second\n\n![image](${imageUrl})`, () => 'blob:expired-session')
    vi.mocked(loadDocumentSnapshotsAsync).mockResolvedValue([first, second])
    vi.mocked(createRemoteAssetMap).mockResolvedValue({ [imageUrl]: 'blob:current-session' })
    const store = useReaderStore()

    await store.bootstrap()
    expect(store.currentDocument?.regions[1]?.html).toContain('<strong>Software</strong>')
    expect(store.currentDocument?.regions[1]?.html).not.toContain('HTML 已隐藏')
    expect(createRemoteAssetMap).not.toHaveBeenCalled()

    const opening = store.openDocument(second.id)
    expect(store.currentDocument?.id).toBe(first.id)
    await opening
    expect(store.currentDocument?.id).toBe(second.id)
    expect(store.currentDocument?.regions[1]?.html).toContain('blob:current-session')
    expect(store.currentDocument?.regions[1]?.html).not.toContain('blob:expired-session')
    expect(saveDocumentSnapshot).toHaveBeenCalledTimes(2)
    await store.openDocument(second.id)
    expect(createRemoteAssetMap).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })

  it.each([true, false])('resolves local images before activating a restored tab (disk readable: %s)', async (readable) => {
    vi.stubGlobal('document', {
      documentElement: { style: { setProperty: vi.fn() } },
      getElementById: () => ({ textContent: '' }),
    })
    try {
      const path = 'C:/BaiduSyncdisk/note.md'
      const saved = parseMarkdown(path, '![图片](old.png)')
      const imagePath = readable ? './.moyue-assets/diagram.png' : 'old.png'
      vi.mocked(loadDocumentSnapshotsAsync).mockResolvedValue([saved])
      if (readable) vi.mocked(readMarkdownPath).mockResolvedValue(`![图片](${imagePath})`)
      else vi.mocked(readMarkdownPath).mockRejectedValue(new Error('File unavailable'))
      let finishImages!: (assets: Record<string, string>) => void
      vi.mocked(createTauriAssetMap).mockReturnValue(new Promise(resolve => { finishImages = resolve }))
      const store = useReaderStore()

      const opening = store.bootstrap()
      await vi.waitFor(() => expect(createTauriAssetMap).toHaveBeenCalledWith(path, expect.arrayContaining([imagePath])))
      expect(readMarkdownPath).toHaveBeenCalledExactlyOnceWith(path)
      expect(store.currentDocument).toBeNull()
      finishImages({ [imagePath]: 'blob:resolved-diagram' })
      await opening

      expect(store.currentDocument?.regions[0]?.html).toContain('blob:resolved-diagram')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
