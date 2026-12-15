import { afterEach, describe, expect, it, vi } from 'vitest'
import { listFileSystemEntries, openMarkdownFolderAt, watchDirectoryPath } from './fileService'

const watch = vi.hoisted(() => vi.fn())
const stat = vi.hoisted(() => vi.fn())
const readTextFile = vi.hoisted(() => vi.fn())
const readDir = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: vi.fn(), convertFileSrc: (path: string) => path }))
vi.mock('@tauri-apps/plugin-fs', async importOriginal => ({ ...await importOriginal<typeof import('@tauri-apps/plugin-fs')>(), readDir, readTextFile, watch, stat }))

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

it('reads the absolute directory when listing a Windows drive root', async () => {
  readDir.mockResolvedValueOnce([])
  await listFileSystemEntries('E:/')
  expect(readDir).toHaveBeenCalledExactlyOnceWith('E:/')
})

it('reads folder imports in bounded batches and preserves traversal order', async () => {
  const root = 'C:/notes'
  const names = Array.from({ length: 9 }, (_, index) => `note-${index}.md`)
  readDir.mockImplementation(async (path: string) => path === root
    ? [{ name: 'nested', isDirectory: true }, { name: 'node_modules', isDirectory: true }, { name: 'last.qmd', isDirectory: false }]
    : names.map(name => ({ name, isDirectory: false })))
  const pending: (() => void)[] = []
  readTextFile.mockImplementation((path: string) => new Promise(resolve => pending.push(() => resolve(path))))

  const importing = openMarkdownFolderAt(root)
  await vi.waitFor(() => expect(pending).toHaveLength(8))
  pending.splice(0).reverse().forEach(finish => finish())
  await vi.waitFor(() => expect(pending).toHaveLength(2))
  pending.splice(0).reverse().forEach(finish => finish())

  const paths = [...names.map(name => `${root}/nested/${name}`), `${root}/last.qmd`]
  expect(await importing).toEqual(paths.map(path => ({ path, source: path })))
  expect(readDir.mock.calls.map(([path]) => path)).toEqual([root, `${root}/nested`])
})

describe('directory watcher', () => {
  it('forwards native changes and stops forwarding after cleanup', async () => {
    vi.useFakeTimers()
    const stopNative = vi.fn()
    let trigger: (() => void) | undefined
    watch.mockImplementationOnce(async (_path: string, callback: () => void) => {
      trigger = callback
      return stopNative
    })
    const onChange = vi.fn()
    const stop = await watchDirectoryPath('C:/notes', onChange)

    await vi.advanceTimersByTimeAsync(60_000)
    expect(onChange).not.toHaveBeenCalled()
    trigger?.()
    expect(onChange).toHaveBeenCalledTimes(1)
    stop?.()
    trigger?.()
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(stopNative).toHaveBeenCalledTimes(1)
  })

  it('skips idle reads but handles external edits with unchanged metadata', async () => {
    vi.useFakeTimers()
    stat.mockResolvedValue({ size: 6, mtime: new Date(1) })
    readTextFile.mockResolvedValueOnce('before').mockResolvedValue('after')
    let notify!: (event: { paths: string[] }) => void
    watch.mockImplementationOnce(async (_, cb) => { notify = cb; return vi.fn() })
    const onChange = vi.fn()
    const stop = await import('./fileService').then(({ watchMarkdownPath }) => watchMarkdownPath('C:/notes/readme.md', onChange))

    await vi.advanceTimersByTimeAsync(20 * 60_000)
    notify({ paths: ['C:/notes/other.md'] })
    await vi.advanceTimersByTimeAsync(0)
    expect(readTextFile).toHaveBeenCalledTimes(1)
    notify({ paths: ['C:\\notes\\readme.md'] })
    await vi.advanceTimersByTimeAsync(0)

    expect(onChange).toHaveBeenCalledTimes(1)
    stop?.()
  })

  it('checks metadata when native watch is unavailable', async () => {
    vi.useFakeTimers()
    watch.mockRejectedValueOnce(new Error('unsupported'))
    stat.mockResolvedValue({ size: 6, mtime: new Date(1) })
    readTextFile.mockResolvedValueOnce('before').mockResolvedValue('after!')
    const onChange = vi.fn()
    const stop = await import('./fileService').then(m => m.watchMarkdownPath('C:/notes/readme.md', onChange))
    await vi.advanceTimersByTimeAsync(6000)
    expect(readTextFile).toHaveBeenCalledTimes(1)
    stat.mockResolvedValue({ size: 6, mtime: new Date(2) })
    await vi.advanceTimersByTimeAsync(1500)
    expect(onChange).toHaveBeenCalledTimes(1)
    stop?.()
  })
})
