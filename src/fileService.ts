import { sharedAssets as findSharedAssets } from './assetReferences'
import { convertFileSrc, invoke, isTauri as tauriIsTauri } from '@tauri-apps/api/core'
import { appDataDir, configDir } from '@tauri-apps/api/path'
import { open, save } from '@tauri-apps/plugin-dialog'
import { copyFile, mkdir, readDir, readFile, readTextFile, stat, watch, writeFile, writeTextFile } from '@tauri-apps/plugin-fs'
import { renderMarkdownFragment } from './markdown/fragment'
import { markdownMediaDestinations } from './markdown/mediaDestinations'
import { isQuarkImageUrl } from './markdown/shared'
import { promoteClipboardImageLinks } from './pasteMarkdown'

const isTauri = () => tauriIsTauri()

export type BrowserAssetMap = Readonly<Record<string, string>>
export interface OpenedFile { path: string; source: string; assets?: BrowserAssetMap }
export interface WorkspaceFile { path: string; name: string; size?: number; createdAt?: number; modifiedAt?: number }
export interface FileSystemEntry { path: string; name: string; isDirectory: boolean; size?: number; createdAt?: number; modifiedAt?: number }
export interface MarkdownExportAsset { url: string; name: string; mime: string; bytes: Uint8Array }
export type PandocExportFormat = 'docx' | 'epub' | 'latex' | 'odt' | 'rtf' | 'mediawiki'
export interface PandocExportOptions { css?: string; referenceDocx?: string; chapterDepth?: number; title?: string }

export async function watchDirectoryPath(path: string, onChange: () => void): Promise<(() => void) | null> {
  if (!isTauri()) return null
  let stopped = false
  let stopNative = () => {}
  const notify = () => { if (!stopped) onChange() }
  let timer: ReturnType<typeof globalThis.setInterval> | undefined
  try {
    stopNative = await watch(path, event => {
      if (typeof event?.type === 'object' && 'access' in event.type) return
      notify()
    }, { delayMs: 700 })
  } catch { timer = globalThis.setInterval(notify, 1500) }
  return () => { stopped = true; globalThis.clearInterval(timer); stopNative() }
}

export async function watchMarkdownPath(path: string, onChange: () => void): Promise<(() => void) | null> {
  if (!isTauri()) return null
  const directory = dirnameOf(path)
  let lastSource: string | null = null
  let lastStamp: string | undefined
  let pending = false
  let checking = false
  let stopped = false
  const check = async (force = false) => {
    if (stopped) return
    if (checking) { pending ||= force; return }
    checking = true
    try {
      const info = await stat(path).catch(() => null)
      const stamp = info?.mtime ? [info.size, info.mtime.getTime(), info.birthtime?.getTime()].join(':') : undefined
      if (stopped || (!force && stamp && stamp === lastStamp)) return
      const source = await readTextFile(path)
      if (stopped) return
      lastStamp = stamp
      if (lastSource !== null && source !== lastSource) onChange()
      lastSource = source
    } catch {
      lastStamp = undefined
    } finally {
      checking = false
      if (pending) { pending = false; void check(true) }
    }
  }
  let stopNative = () => {}
  let interval = 30_000
  try {
    stopNative = await watch(directory || path, event => {
      if (typeof event.type === 'object' && 'access' in event.type) return
      if (!event.paths.length || event.paths.some(changed => assetKey(changed) === assetKey(path))) void check(true)
    }, { delayMs: 700 })
  } catch { interval = 1500 }
  await check()
  // A missed native event only needs a metadata check, not another full read.
  const timer = globalThis.setInterval(() => { void check() }, interval)
  return () => { stopped = true; globalThis.clearInterval(timer); stopNative() }
}

export function resolveMarkdownAssetUrl(markdownPath: string, url: string, browserAssets?: BrowserAssetMap): string {
  const value = url.trim()
  if (!value || value.startsWith('#')) return url
  const remoteAsset = browserAssets?.[value]
  if (remoteAsset) return remoteAsset
  const match = value.match(/^([^?#]*)(.*)$/)
  const rawPath = match?.[1] ?? value
  const localPath = localAssetPath(decodeUrlPath(rawPath))
  if (!localPath) return url

  const absolutePath = resolveLocalAssetPath(markdownPath, localPath)
  const loadedUrl = browserAssets?.[assetKey(absolutePath)] ?? browserAssets?.[assetKey(localPath)]
  if (loadedUrl) return `${loadedUrl}${match?.[2] ?? ''}`
  if (isTauri() && !isLocalMarkdownAssetPath(markdownPath, absolutePath)) return ''
  if (!isTauri()) return url
  return `${convertFileSrc(absolutePath)}${match?.[2] ?? ''}`
}

export async function createTauriAssetMap(markdownPath: string, urls: Iterable<string>): Promise<Record<string, string>> {
  const assets: Record<string, string> = {}
  if (!isTauri()) return assets
  let sessionAssetRoot = ''
  try { sessionAssetRoot = await appDataDir() } catch { /* Fall back to document-local assets only. */ }
  const typoraAssetRoot = await configDir().then((root) => `${root}/Typora/typora-user-images`, () => '')
  for (const url of new Set(urls)) {
    const rawPath = url.trim().match(/^([^?#]*)/)?.[1] ?? ''
    const localPath = localAssetPath(decodeUrlPath(rawPath))
    if (!localPath || !isImagePath(localPath)) continue
    const absolutePath = resolveLocalAssetPath(markdownPath, localPath)
    if (assets[assetKey(absolutePath)]) continue
    const isTyporaImage = isAssetInsideDirectory(typoraAssetRoot, absolutePath)
    if (!isLocalMarkdownAssetPath(markdownPath, absolutePath) && !isInternalSessionAssetPath(sessionAssetRoot, absolutePath) && !isTyporaImage) continue
    try {
      const response = await invoke<ArrayBuffer | number[]>('read_local_image', { path: absolutePath })
      const bytes = response instanceof ArrayBuffer ? new Uint8Array(response) : Uint8Array.from(response)
      assets[assetKey(absolutePath)] = URL.createObjectURL(new Blob([bytes], { type: imageMimeType(absolutePath) }))
    } catch (error) { console.error(`无法读取 Markdown 图片：${absolutePath}`, error) }
  }
  return assets
}

export async function createRemoteAssetMap(urls: Iterable<string>): Promise<Record<string, string>> {
  if (!isTauri()) return {}
  const candidates = [...new Set(urls)].filter(isSupportedRemoteImage)
  const entries = await Promise.all(candidates.map(async (url) => {
    try {
      const result = await invoke<{ bytes: number[]; mime: string }>('read_remote_image', { url })
      const bytes = Uint8Array.from(result.bytes)
      return [url, URL.createObjectURL(new Blob([bytes], { type: result.mime || 'image/jpeg' }))] as const
    } catch (error) {
      console.warn(`无法缓存远程图片（${remoteImageLogTarget(url)}）`, error instanceof Error ? error.message : String(error))
      return null
    }
  }))
  return Object.fromEntries(entries.filter((entry): entry is readonly [string, string] => Boolean(entry)))
}

export function remoteImageLogTarget(value: string): string {
  try { return new URL(value).hostname || '未知主机' } catch { return '无效地址' }
}

export async function authorizeMarkdownAssets(markdownPath: string): Promise<void> {
  if (!isTauri()) return
  const directory = dirnameOf(markdownPath)
  if (!directory) return
  await invoke('allow_asset_directory', { path: directory })
}

/**
 * Persist an image pasted into a real Markdown file next to that file.
 * Keeping the image out of the Markdown source avoids enormous base64 strings
 * making the editor difficult to navigate and keeps the document portable.
 */
export function withRelativePathPrefix(path: string, enabled = false) {
  return enabled && path && !/^(?:[a-z][a-z\d+.-]*:|\/\/|\/|\.{1,2}\/|#)/i.test(path) ? `./${path}` : path
}

export async function saveClipboardImage(markdownPath: string, image: Blob, relativePathPrefix = false): Promise<string | null> {
  if (!isTauri()) return null
  const directory = dirnameOf(markdownPath)
  if (!directory) return null

  const assetDirectory = `${directory}/.moyue-assets`
  await mkdir(assetDirectory, { recursive: true })
  const extension = clipboardImageExtension(image.type)
  const fileName = `pasted-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${extension}`
  const absolutePath = `${assetDirectory}/${fileName}`
  await writeFile(absolutePath, new Uint8Array(await image.arrayBuffer()), { createNew: true })
  await authorizeMarkdownAssets(markdownPath)
  return withRelativePathPrefix(`.moyue-assets/${fileName}`, relativePathPrefix)
}

export function createBrowserAssetMap(files: File[]): Record<string, string> {
  const assets: Record<string, string> = {}
  for (const file of files) {
    const path = file.webkitRelativePath || file.name
    if (!isImagePath(path) && !/\.(?:mp4|m4v|mov|webm|ogv|ogg|vtt)$/i.test(path)) continue
    assets[assetKey(path)] = URL.createObjectURL(file)
  }
  return assets
}

export async function openMarkdownFile(): Promise<OpenedFile[]> {
  if (isTauri()) {
    const paths = await invoke<string[]>('pick_markdown_files').catch((error: unknown) => {
      throw error instanceof Error ? error : new Error(String(error))
    })
    return Promise.all(paths.map(async (path) => ({ path, source: await readTextFile(path) })))
  }
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.md,.markdown,.qmd,text/markdown,text/x-markdown,image/*,video/*,.m4v,.ogv,.ogg,.vtt'
    input.multiple = true
    let settled = false
    const finish = async () => {
      if (settled) return
      settled = true
      resolve(await filesToOpened(input.files))
    }
    input.onchange = () => { void finish() }
    input.oncancel = () => { settled = true; resolve([]) }
    input.click()
  })
}

export async function openMarkdownFolder(): Promise<OpenedFile[]> {
  if (isTauri()) {
    const selected = await selectMarkdownFolder()
    return selected ? openMarkdownFolderAt(selected) : []
  }
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.webkitdirectory = true
    let settled = false
    const finish = async () => {
      if (settled) return
      settled = true
      resolve(await filesToOpened(input.files))
    }
    input.onchange = () => { void finish() }
    input.oncancel = () => { settled = true; resolve([]) }
    input.click()
  })
}

export async function selectMarkdownFolder(): Promise<string | null> {
  if (!isTauri()) return null
  const selected = await open({ directory: true, multiple: false })
  return !selected || Array.isArray(selected) ? null : selected
}

export async function openMarkdownFolderAt(path: string): Promise<OpenedFile[]> {
  if (!isTauri()) throw new Error('浏览器预览无法重新打开本地文件夹，请使用桌面端')
  return scanDirectory(path)
}

export async function listMarkdownFiles(path: string): Promise<WorkspaceFile[]> {
  if (!isTauri()) return []
  const directory = dirnameOf(path)
  if (!directory) return []
  const entries = await readDir(directory)
  const files = await Promise.all(entries
    .filter((entry) => !entry.isDirectory && /\.(md|markdown|qmd)$/i.test(entry.name))
    .map(async (entry) => ({ name: entry.name, path: `${directory}/${entry.name}`, ...(await readFileStats(`${directory}/${entry.name}`)) })))
  return files.sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'))
}

export async function listDirectoryFiles(path: string): Promise<WorkspaceFile[]> {
  if (!isTauri()) return []
  const directory = dirnameOf(path)
  if (!directory) return []
  const entries = await readDir(directory)
  const files = await Promise.all(entries
    .filter((entry) => !entry.isDirectory)
    .map(async (entry) => ({ name: entry.name, path: `${directory}/${entry.name}`, ...(await readFileStats(`${directory}/${entry.name}`)) })))
  return files.sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'))
}

export async function listFileSystemEntries(path: string): Promise<FileSystemEntry[]> {
  if (!isTauri()) throw new Error('浏览器预览无法读取系统文件树，请使用桌面端打开')
  const directory = path.replace(/\\/g, '/').replace(/\/+$/, '') || '/'
  const entries = await readDir(/^[A-Za-z]:$/.test(directory) ? `${directory}/` : directory)
  const files = await Promise.all(entries
    .map(async (entry) => {
      const entryPath = directory === '/' ? `/${entry.name}` : `${directory}/${entry.name}`
      return { name: entry.name, path: entryPath, isDirectory: Boolean(entry.isDirectory), ...(await readFileStats(entryPath)) }
    }))
  return files.sort((left, right) => Number(right.isDirectory) - Number(left.isDirectory) || left.name.localeCompare(right.name, 'zh-CN'))
}

export async function readMarkdownPath(path: string): Promise<string> {
  if (!isTauri()) throw new Error('浏览器预览无法读取未载入文件，请使用桌面端打开')
  return readTextFile(path)
}

export async function markdownPathExists(path: string): Promise<boolean> {
  if (!isTauri()) return false
  try { return !(await stat(path)).isDirectory } catch { return false }
}

export async function createMarkdownFile(path: string, source = ''): Promise<void> {
  if (!isTauri()) throw new Error('浏览器预览无法新建文件，请使用桌面端打开')
  if (!/\.(md|markdown|qmd)$/i.test(path)) throw new Error('只能创建 Markdown / Quarto 文件')
  await writeTextFile(path, source, { createNew: true })
}

export async function saveMarkdownFile(source: string, suggestedPath = '剪贴板', createOnly = false): Promise<string | null> {
  if (!isTauri()) throw new Error('浏览器预览无法保存文件，请使用桌面端打开')
  const selected = await save({
    defaultPath: `${suggestedPath}.md`,
    filters: [{ name: 'Markdown / Quarto', extensions: ['md', 'markdown', 'qmd'] }],
  })
  if (!selected) return null
  const path = /\.(md|markdown|qmd)$/i.test(selected) ? selected : `${selected}.md`
  // Only the exact path shown in the native save dialog can be confirmed for replacement.
  if (!createOnly && selected === path) await writeMarkdownFile(path, source)
  else await createMarkdownFile(path, source)
  return path
}

export async function writeMarkdownFile(path: string, source: string, expectedSource?: string): Promise<void> {
  if (!isTauri()) throw new Error('浏览器预览无法写入文件，请使用桌面端打开')
  if (!/\.(md|markdown|qmd)$/i.test(path)) throw new Error('只能写入 Markdown / Quarto 文件')
  await invoke('write_markdown_checked', { path, source, expectedSource: expectedSource ?? null })
}

export async function saveExportFile(source: string, defaultName: string, extension: string, filterName: string): Promise<string | null> {
  if (!isTauri()) {
    return downloadExport(new Blob([source], { type: extension === 'html' ? 'text/html;charset=utf-8' : 'text/plain;charset=utf-8' }), `${defaultName}.${extension}`)
  }
  const selected = await save({ defaultPath: `${defaultName}.${extension}`, filters: [{ name: filterName, extensions: [extension] }] })
  if (!selected) return null
  const path = selected.toLowerCase().endsWith(`.${extension.toLowerCase()}`) ? selected : `${selected}.${extension}`
  await writeTextFile(path, source)
  return path
}

export async function saveBinaryExportFile(bytes: Uint8Array, defaultName: string, extension: string, filterName: string, mime: string): Promise<string | null> {
  if (!isTauri()) {
    const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: mime })
    return downloadExport(blob, `${defaultName}.${extension}`)
  }
  const selected = await save({ defaultPath: `${defaultName}.${extension}`, filters: [{ name: filterName, extensions: [extension] }] })
  if (!selected) return null
  const path = selected.toLowerCase().endsWith(`.${extension.toLowerCase()}`) ? selected : `${selected}.${extension}`
  await writeFile(path, bytes)
  return path
}

function downloadExport(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url; anchor.download = filename; anchor.hidden = true
  document.body.append(anchor)
  anchor.click()
  // WebViews may dispatch the download after click returns.
  window.setTimeout(() => { anchor.remove(); URL.revokeObjectURL(url) }, 30000)
  return filename
}

export async function savePdfExportFile(source: string, defaultName: string): Promise<string | null> {
  if (!isTauri()) return null
  const selected = await save({ defaultPath: `${defaultName}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] })
  if (!selected) return null
  const path = selected.toLowerCase().endsWith('.pdf') ? selected : `${selected}.pdf`
  await invoke('export_html_to_pdf', { source, path })
  return path
}

export async function importDocumentWithPandoc(defaultExtension: 'md' | 'markdown' = 'md'): Promise<OpenedFile | null> {
  if (!isTauri()) throw new Error('Office / 电子书导入需要桌面端和 Pandoc')
  const selected = await open({
    multiple: false,
    filters: [{ name: '可转换文档', extensions: ['docx', 'odt', 'rtf', 'epub', 'tex', 'latex', 'ltx', 'rst', 'rest', 'org', 'wiki', 'dokuwiki', 'textile', 'opml'] }],
  })
  if (!selected || Array.isArray(selected)) return null
  const sourceName = selected.replace(/\\/g, '/').split('/').pop()?.replace(/\.[^.]+$/, '') || '导入文档'
  const target = await save({
    defaultPath: `${sourceName}.${defaultExtension}`,
    filters: [{ name: 'Markdown', extensions: ['md', 'markdown'] }],
  })
  if (!target) return null
  const targetPath = /\.(md|markdown)$/i.test(target) ? target : `${target}.${defaultExtension}`
  await invoke('pandoc_import_document', { sourcePath: selected, targetPath })
  return { path: targetPath, source: await readTextFile(targetPath) }
}

export async function selectDocxReference(): Promise<string | null> {
  if (!isTauri()) throw new Error('Word 样式模板需要桌面端')
  const path = await open({ multiple: false, filters: [{ name: 'Word 样式模板', extensions: ['docx'] }] })
  return typeof path === 'string' ? path : null
}

export async function exportDocumentWithPandoc(source: string, defaultName: string, format: PandocExportFormat, markdownPath: string, options: PandocExportOptions = {}): Promise<string | null> {
  if (!isTauri()) throw new Error('此导出格式需要桌面端和 Pandoc')
  const formats: Record<PandocExportFormat, { extension: string; name: string }> = {
    docx: { extension: 'docx', name: 'Word 文档' },
    epub: { extension: 'epub', name: 'EPUB 电子书' },
    latex: { extension: 'tex', name: 'LaTeX 源码' },
    odt: { extension: 'odt', name: 'OpenDocument 文档' },
    rtf: { extension: 'rtf', name: 'RTF 文档' },
    mediawiki: { extension: 'wiki', name: 'MediaWiki 源码' },
  }
  const meta = formats[format]
  const selected = await save({ defaultPath: `${defaultName}.${meta.extension}`, filters: [{ name: meta.name, extensions: [meta.extension] }] })
  if (!selected) return null
  const targetPath = selected.toLowerCase().endsWith(`.${meta.extension}`) ? selected : `${selected}.${meta.extension}`
  await invoke('pandoc_export_document', { source, targetPath, format, resourcePath: dirnameOf(markdownPath) || null, css: options.css ?? null, referenceDocx: options.referenceDocx || null, chapterDepth: options.chapterDepth ?? 3, title: options.title ?? defaultName })
  return targetPath
}

export async function importMarkdownAsset(markdownPath: string, kind: 'image' | 'video', relativePathPrefix = false): Promise<string | null> {
  if (!isTauri()) throw new Error('媒体导入需要桌面端，浏览器预览可继续使用网络地址')
  const filters = kind === 'image'
    ? [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'jif', 'jfif', 'jiff', 'gif', 'webp', 'avif', 'bmp', 'svg'] }]
    : [{ name: '视频', extensions: ['mp4', 'webm', 'mov', 'm4v', 'ogv', 'ogg'] }]
  const selected = await open({ multiple: false, filters })
  if (!selected || Array.isArray(selected)) return null
  return importMarkdownAssetFromPath(markdownPath, kind, selected, relativePathPrefix)
}

export async function importMarkdownAssetFromPath(markdownPath: string, kind: 'image' | 'video', selected: string, relativePathPrefix = false): Promise<string> {
  if (!isTauri()) throw new Error('媒体导入需要桌面端')
  const directory = dirnameOf(markdownPath)
  if (!directory) throw new Error('请先将 Markdown 保存到本地，再导入媒体')
  const assetDirectory = `${directory}/.moyue-assets`
  await mkdir(assetDirectory, { recursive: true })
  const originalName = selected.replace(/\\/g, '/').split('/').pop() || `${kind}-${Date.now()}`
  const dot = originalName.lastIndexOf('.')
  const stem = (dot > 0 ? originalName.slice(0, dot) : originalName).replace(/[^\w\u3400-\u9fff-]+/g, '-').replace(/^-+|-+$/g, '') || kind
  const extension = dot > 0 ? originalName.slice(dot + 1).toLowerCase() : kind === 'image' ? 'png' : 'mp4'
  const fileName = `${stem}-${Date.now().toString(36)}.${extension}`
  await copyFile(selected, `${assetDirectory}/${fileName}`)
  await authorizeMarkdownAssets(markdownPath)
  return withRelativePathPrefix(`.moyue-assets/${fileName}`, relativePathPrefix)
}

export async function uploadMarkdownImage(endpoint: string, key = '', imagePath?: string): Promise<string | null> {
  if (!isTauri()) throw new Error('PicList 上传需要桌面端')
  const selected = imagePath ?? await open({ multiple: false, filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'jif', 'jfif', 'jiff', 'gif', 'webp', 'avif', 'bmp', 'svg'] }] })
  if (!selected || Array.isArray(selected)) return null
  return invoke<string>('upload_piclist_image', { path: selected, endpoint, key: key || null })
}

export function localEditorImagePath(markdownPath: string, url: string): string | null {
  const local = localAssetPath(decodeUrlPath(url.split(/[?#]/, 1)[0]))
  return local ? resolveLocalAssetPath(markdownPath, local) : null
}

function imageExtension(url: string, mime: string) {
  const fromUrl = url.match(/\.([a-z0-9]{2,5})(?:[?#]|$)/i)?.[1]?.toLowerCase()
  if (fromUrl && /^(?:avif|bmp|gif|jiff?|jfif|jpe?g|png|svg|webp)$/.test(fromUrl)) return fromUrl === 'jpeg' ? 'jpg' : fromUrl
  return ({ 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/avif': 'avif', 'image/bmp': 'bmp' } as Record<string, string>)[mime] ?? 'jpg'
}

export async function downloadMarkdownImages(
  markdownPath: string,
  source: string,
  relativePathPrefix = false,
  options: { includeClipboardCache?: boolean } = {},
): Promise<{ source: string; count: number; failed: number }> {
  if (!isTauri()) throw new Error('下载远程图片需要桌面端')
  const directory = dirnameOf(markdownPath)
  if (!directory) throw new Error('请先将 Markdown 保存到本地')
  const pattern = /(!\[(?:\\.|[^\\\]\n])*\]\()(<[^>\n]+>|[^)\s\n]+)(\))/gi
  const normalizedSource = promoteClipboardImageLinks(source)
  const cacheRoot = options.includeClipboardCache ? await appDataDir() : ''
  const urls = new Set(Array.from(normalizedSource.matchAll(pattern), (match) => match[2].replace(/^<|>$/g, '')))
  const images = [...urls].flatMap((url) => {
    if (/^https?:\/\//i.test(url)) return [{ url, cachedPath: '' }]
    if (!cacheRoot) return []
    const path = localAssetPath(decodeUrlPath(url))
    if (!path || !isImagePath(path) || !isInternalSessionAssetPath(cacheRoot, path)) return []
    return [{ url, cachedPath: normalizeLocalPath(path) }]
  })
  if (!images.length) return { source, count: 0, failed: 0 }
  const assetDirectory = `${directory}/.moyue-assets`
  await mkdir(assetDirectory, { recursive: true })
  const replacements = new Map<string, string>()
  const downloadId = crypto.randomUUID()
  const batchSize = 4
  for (let offset = 0; offset < images.length; offset += batchSize) {
    await Promise.allSettled(images.slice(offset, offset + batchSize).map(async ({ url, cachedPath }, index) => {
      const namePrefix = `download-${downloadId}-${offset + index + 1}`
      let name: string
      if (cachedPath) {
        name = `${namePrefix}.${imageExtension(cachedPath, '')}`
        await copyFile(cachedPath, `${assetDirectory}/${name}`)
      } else {
        const image = await invoke<{ bytes: number[]; mime: string }>('download_remote_image', { url: url.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, '$1') })
        name = `${namePrefix}.${imageExtension(url, image.mime)}`
        await writeFile(`${assetDirectory}/${name}`, Uint8Array.from(image.bytes))
      }
      replacements.set(url, withRelativePathPrefix(`.moyue-assets/${name}`, relativePathPrefix))
    }))
  }
  if (!replacements.size) throw new Error(options.includeClipboardCache ? '图片未能保存到 Markdown 同目录' : '远程图片下载失败，请检查图片地址或网络')
  await authorizeMarkdownAssets(markdownPath)
  return {
    source: normalizedSource.replace(pattern, (match, before: string, wrapped: string, after: string) => {
      const value = wrapped.replace(/^<|>$/g, '')
      return `${before}${replacements.get(value) ?? wrapped}${after}`
    }),
    count: replacements.size,
    failed: images.length - replacements.size,
  }
}

export async function cachePastedRemoteImages(source: string): Promise<{ source: string; count: number; failed: number }> {
  if (!isTauri()) return { source, count: 0, failed: 0 }
  const directory = (await appDataDir()).replace(/\\/g, '/').replace(/\/$/, '')
  const result = await downloadMarkdownImages(`${directory}/clipboard.md`, source)
  const encodedDirectory = encodeURI(directory).replace(/[?#]/g, (character) => encodeURIComponent(character))
  return { ...result, source: result.source.replace(/(!\[[^\]\n]*\]\()\.moyue-assets\//g, (_match, prefix: string) => `${prefix}${encodedDirectory}/.moyue-assets/`) }
}

function managedAssetPath(markdownPath: string, markdownUrl: string) {
  const directory = dirnameOf(markdownPath)
  const localPath = localAssetPath(decodeUrlPath(markdownUrl.match(/^([^?#]*)/)?.[1] ?? markdownUrl))
  if (!directory || !localPath) throw new Error('只能管理本地图片')
  const absolute = resolveLocalAssetPath(markdownPath, localPath)
  const assetDirectory = `${assetKey(directory)}/.moyue-assets/`
  if (!assetKey(absolute).startsWith(assetDirectory)) throw new Error('只能重命名或删除 .moyue-assets 中的图片')
  return absolute
}

export async function renameMarkdownAsset(markdownPath: string, markdownUrl: string, nextName: string, relativePathPrefix = false): Promise<string> {
  if (!isTauri()) throw new Error('图片重命名需要桌面端')
  const sourcePath = managedAssetPath(markdownPath, markdownUrl)
  const safeName = nextName.trim().replace(/[\\/:*?"<>|]/g, '-')
  if (!safeName || !/\.(?:avif|bmp|gif|jiff?|jfif|jpe?g|png|svg|webp)$/i.test(safeName)) throw new Error('请输入带图片扩展名的有效文件名')
  const targetPath = `${sourcePath.slice(0, sourcePath.lastIndexOf('/') + 1)}${safeName}`
  if (assetKey(sourcePath) === assetKey(targetPath)) return markdownUrl
  // Keep the original valid for other documents and for an abandoned edit.
  await writeFile(targetPath, await readFile(sourcePath), { createNew: true })
  const folder = sourcePath.slice(dirnameOf(markdownPath).replace(/\/$/, '').length + 1, sourcePath.lastIndexOf('/') + 1)
  const encoded = (folder + safeName).split('/').map(part => encodeURIComponent(part).replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/')
  return withRelativePathPrefix(encoded, relativePathPrefix || markdownUrl.trim().startsWith('./')) + (markdownUrl.match(/[?#].*$/)?.[0] ?? '')
}

export async function removeMarkdownAsset(markdownPath: string, markdownUrl: string): Promise<void> {
  if (!isTauri()) throw new Error('图片删除需要桌面端')
  await invoke('remove_managed_asset', { markdownPath, assetPath: managedAssetPath(markdownPath, markdownUrl) })
}

export async function organizeMarkdownAssets(markdownPath: string, source: string, relativePathPrefix = false): Promise<{ source: string; count: number }> {
  if (!isTauri()) throw new Error('媒体整理需要桌面端')
  const directory = dirnameOf(markdownPath)
  if (!directory) throw new Error('请先将 Markdown 保存到本地，再整理媒体')
  const destinations = markdownMediaDestinations(source)
  const urls = destinations.map(item => item.url)
  const replacements = new Map<string, string>()
  const assetDirectory = `${directory}/.moyue-assets`
  let count = 0
  for (const original of new Set(urls)) {
    const value = original.startsWith('<') && original.endsWith('>') ? original.slice(1, -1) : original
    const pathPart = value.match(/^([^?#]*)(.*)$/)
    const localPath = localAssetPath(decodeUrlPath(pathPart?.[1] ?? value))
    if (!localPath || !/\.(?:avif|bmp|gif|jiff?|jfif|jpe?g|png|svg|webp|mp4|webm|mov|m4v|ogv|ogg)$/i.test(localPath)) continue
    const absolutePath = resolveLocalAssetPath(markdownPath, localPath)
    if (assetKey(absolutePath).startsWith(`${assetKey(assetDirectory)}/`)) continue
    if (!count) await mkdir(assetDirectory, { recursive: true })
    const originalName = absolutePath.split('/').pop() || `media-${count + 1}`
    const dot = originalName.lastIndexOf('.')
    const stem = (dot > 0 ? originalName.slice(0, dot) : originalName).replace(/[^\w\u3400-\u9fff-]+/g, '-').replace(/^-+|-+$/g, '') || 'media'
    const extension = dot > 0 ? originalName.slice(dot + 1).toLowerCase() : 'bin'
    const fileName = `${stem}-${Date.now().toString(36)}-${count + 1}.${extension}`
    const targetPath = `${assetDirectory}/${fileName}`
    await writeFile(targetPath, await readFile(absolutePath), { createNew: true })
    replacements.set(original, withRelativePathPrefix(`.moyue-assets/${fileName}${pathPart?.[2] ?? ''}`, relativePathPrefix))
    count += 1
  }
  if (!count) return { source, count: 0 }
  await authorizeMarkdownAssets(markdownPath)
  for (const { from, to, url } of destinations.reverse()) {
    const replacement = replacements.get(url)
    if (replacement) source = source.slice(0, from) + replacement + source.slice(to)
  }
  return { source, count }
}

export async function readMarkdownExportAssets(markdownPath: string, source: string): Promise<MarkdownExportAsset[]> {
  if (!isTauri()) return []
  const urls: string[] = []
  renderMarkdownFragment(source, url => { urls.push(url); return url })
  const result: MarkdownExportAsset[] = []
  for (const [index, value] of [...new Set(urls)].entries()) {
    const rawPath = value.match(/^([^?#]*)/)?.[1] ?? value
    const localPath = localAssetPath(decodeUrlPath(rawPath))
    if (!localPath || !/\.(?:avif|bmp|gif|jiff?|jfif|jpe?g|png|svg|webp|mp4|m4v|mov|webm|ogv|ogg|vtt)$/i.test(localPath)) continue
    const absolutePath = resolveLocalAssetPath(markdownPath, localPath)
    try {
      const extension = absolutePath.split('.').pop()?.toLowerCase() || 'bin'
      const base = absolutePath.split('/').pop()?.replace(/[^\w\u3400-\u9fff.-]+/g, '-') || `asset-${index + 1}.${extension}`
      const name = `${index + 1}-${base}`
      const mime = extension === 'vtt' ? 'text/vtt' : extension === 'svg' ? 'image/svg+xml' : ['jpg', 'jpeg', 'jif', 'jfif', 'jiff'].includes(extension) ? 'image/jpeg' : extension === 'mp4' || extension === 'm4v' ? 'video/mp4' : extension === 'mov' ? 'video/quicktime' : extension === 'webm' ? 'video/webm' : extension === 'ogv' || extension === 'ogg' ? 'video/ogg' : `image/${extension}`
      result.push({ url: value, name, mime, bytes: await readFile(absolutePath) })
    } catch {
      throw new Error(`导出资源读取失败：${value}。请修复缺失引用后重试，未导出不完整文件。`)
    }
  }
  return result
}

export async function createMarkdownDirectory(path: string): Promise<void> {
  if (!isTauri()) throw new Error('浏览器预览无法新建文件夹，请使用桌面端打开')
  await mkdir(path)
}

export async function selectFileSystemDirectory(): Promise<string | null> {
  if (!isTauri()) throw new Error('浏览器预览无法选择系统目录，请使用桌面端打开')
  const selected = await open({ directory: true, multiple: false })
  return typeof selected === 'string' ? selected : null
}

export async function deleteSystemEntry(
  path: string,
  isDirectory: boolean,
  cleanupImages: boolean,
  openDocuments: ReadonlyArray<Pick<OpenedFile, 'path' | 'source'>>,
  scanRoot = dirnameOf(path),
) {
  if (!isTauri()) throw new Error('从系统删除需要桌面端')
  let expectedSource: string | null = null
  let images: string[] = []
  let imageCheckFailed = false
  if (cleanupImages && !isDirectory && /\.(md|markdown|qmd)$/i.test(path)) {
    try {
      const directory = dirnameOf(path)
      const source = await readTextFile(path)
      const candidates = new Set<string>()
      const assetDirectory = `${normalizeLocalPath(directory).replace(/\/$/, '')}/.moyue-assets/`
      for (const { url } of markdownMediaDestinations(source)) {
        const asset = localEditorImagePath(path, url)
        if (!asset) continue
        const name = asset.slice(asset.lastIndexOf('/') + 1)
        if (asset === `${assetDirectory}${name}` && isImagePath(name) && /^download-[0-9a-f-]{36}-\d+\./i.test(name)) candidates.add(name)
      }
      if (candidates.size) {
        const sources = openDocuments.filter(doc => doc.path !== path).map(doc => doc.source)
        const shared = await findSharedAssets(scanRoot, [...candidates], sources, path)
        images = [...candidates].filter(name => !shared.has(name))
        if (images.length) expectedSource = source
      }
    } catch {
      imageCheckFailed = true
    }
  }
  const result = await invoke<{ removedImages: number; failedImages: number }>('delete_system_entry', { path, isDirectory, expectedSource, images })
  return { ...result, imageCheckFailed }
}

export async function renameMarkdownPath(path: string, nextPath: string, scanRoot = dirnameOf(path), openDocuments: readonly OpenedFile[] = []): Promise<string | null> {
  if (!isTauri()) throw new Error('浏览器预览无法重命名文件，请使用桌面端打开')
  if (!/\.(md|markdown|qmd)$/i.test(path) || !/\.(md|markdown|qmd)$/i.test(nextPath)) throw new Error('只能重命名 Markdown / Quarto 文件')
  await invoke('move_path_without_overwrite', { path, nextPath })
  const updatedSource = await moveRenamedMediaDirectory(path, nextPath, scanRoot, openDocuments)
  return updatedSource
}

export async function moveFilePath(path: string, nextPath: string, scanRoot = dirnameOf(path), openDocuments: readonly OpenedFile[] = []): Promise<{ source: string | null; retainedAssets: number }> {
  if (!isTauri()) throw new Error('浏览器预览无法移动文件，请使用桌面端打开')
  if (/\.(md|markdown|qmd)$/i.test(path)) {
    const source = await readTextFile(path)
    const destination = normalizeLocalPath(dirnameOf(nextPath)).replace(/\/$/, '')
    const assetFolder = `moved-${crypto.randomUUID()}`
    const copies = new Map<string, string>()
    const replacements: Array<{ from: number; to: number; url: string }> = []
    for (const { from, to, url } of markdownMediaDestinations(source)) {
      const asset = localEditorImagePath(path, url.trim())
      if (!asset || (!isImagePath(asset) && !/\.(?:mp4|webm|mov|m4v|ogv|ogg|vtt)$/i.test(asset))
        || !isLocalMarkdownAssetPath(path, asset)) continue
      const insideDestination = isLocalMarkdownAssetPath(nextPath, asset)
      if (insideDestination && localEditorImagePath(nextPath, url.trim()) === asset) continue
      let relative = asset.slice(destination.length + 1)
      if (!insideDestination) {
        let copy = copies.get(asset)
        if (!copy) {
          if (!(await stat(asset).catch(() => null))?.isFile) continue
          copy = `.moyue-assets/${assetFolder}/${copies.size + 1}-${asset.split('/').pop()}`
          copies.set(asset, copy)
        }
        relative = copy
      }
      const suffix = source.slice(from, to).match(/[?#].*$/)?.[0] ?? ''
      const encoded = relative.split('/').map(segment => encodeURIComponent(segment).replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16)}`)).join('/')
      replacements.push({ from, to, url: withRelativePathPrefix(encoded, url.startsWith('./')) + suffix })
    }
    if (replacements.length) {
      let nextSource = source
      for (const { from, to, url } of replacements.sort((a, b) => b.from - a.from)) {
        nextSource = nextSource.slice(0, from) + url + nextSource.slice(to)
      }
      const assets = [...copies.keys()]
      let sharedAssets = assets
      if (assets.length) {
        try {
          const sources = openDocuments.filter(doc => doc.path !== path).map(doc => doc.source)
          sharedAssets = [...await findSharedAssets(scanRoot, assets, sources, path)]
        } catch { /* Preserve originals if we cannot check nearby documents. */ }
      }
      const retainedAssets = await invoke<number>('move_markdown_with_assets', { path, nextPath, expectedSource: source, nextSource, assetFolder, assets, sharedAssets })
      return { source: nextSource, retainedAssets }
    }
  }
  await invoke('move_path_without_overwrite', { path, nextPath })
  return { source: null, retainedAssets: 0 }
}

export async function copyMarkdownPath(path: string, nextPath: string): Promise<void> {
  if (!isTauri()) throw new Error('浏览器预览无法创建文件副本，请使用桌面端打开')
  if (!/\.(md|markdown|qmd)$/i.test(path) || !/\.(md|markdown|qmd)$/i.test(nextPath)) throw new Error('只能复制 Markdown / Quarto 文件')
  await writeFile(nextPath, await readFile(path), { createNew: true })
}

export async function openMarkdownDirectory(path: string): Promise<void> {
  if (!isTauri()) throw new Error('浏览器预览无法打开系统目录，请使用桌面端打开')
  const directory = dirnameOf(path)
  if (!directory) throw new Error('当前文件没有可用的目录路径')
  await invoke('open_directory', { path: directory })
}

export async function openFileSystemDirectory(path: string): Promise<void> {
  if (!isTauri()) throw new Error('浏览器预览无法打开系统目录，请使用桌面端打开')
  const normalized = path.replace(/\\/g, '/')
  const directory = /^[A-Za-z]:\/$/.test(normalized) ? normalized : normalized.replace(/\/+$/, '') || '/'
  await invoke('open_directory', { path: directory })
}

async function filesToOpened(files: FileList | null): Promise<OpenedFile[]> {
  if (!files) return []
  const selectedFiles = Array.from(files)
  const assets = createBrowserAssetMap(selectedFiles)
  return Promise.all(selectedFiles.filter((file) => /\.(md|markdown|qmd)$/i.test(file.name)).map(async (file) => ({ path: file.webkitRelativePath || file.name, source: await file.text(), assets })))
}

function dirnameOf(path: string) {
  const normalized = path.replace(/\\/g, '/')
  const separator = normalized.lastIndexOf('/')
  if (separator < 0) return ''
  const parent = normalized.slice(0, separator)
  return /^[A-Za-z]:$/.test(parent) ? `${parent}/` : parent || '/'
}

function normalizeLocalPath(path: string) {
  const normalized = path.replace(/\\/g, '/')
  const drive = normalized.match(/^[A-Za-z]:/)?.[0] ?? ''
  const prefix = drive || (normalized.startsWith('/') ? '/' : '')
  const segments = normalized.slice(prefix.length).split('/')
  const result: string[] = []
  for (const segment of segments) {
    if (!segment || segment === '.') continue
    if (segment === '..') { if (result.length && result[result.length - 1] !== '..') result.pop(); continue }
    result.push(segment)
  }
  return `${prefix}${drive ? '/' : ''}${result.join('/')}`
}

function decodeUrlPath(path: string) {
  try { return decodeURIComponent(path) } catch { return path }
}

function localAssetPath(path: string): string | null {
  const normalized = path.replace(/\\/g, '/')
  if (/^[A-Za-z]:\//.test(normalized)) return normalized
  if (/^file:\/\//i.test(normalized)) {
    const filePath = normalized.replace(/^file:\/\//i, '').replace(/^\/([A-Za-z]:[\\/])/, '$1')
    return filePath || null
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(normalized) || normalized.startsWith('//')) return null
  return normalized
}

function resolveLocalAssetPath(markdownPath: string, assetPath: string) {
  if (/^(?:[A-Za-z]:\/|\/)/.test(assetPath)) return normalizeLocalPath(assetPath)
  const directory = dirnameOf(markdownPath)
  return normalizeLocalPath(directory ? `${directory}/${assetPath}` : assetPath)
}

export function resolveMarkdownPath(markdownPath: string, targetPath: string): string {
  return resolveLocalAssetPath(markdownPath, targetPath)
}

export function splitMarkdownLinkTarget(target: string) {
  const value = target.trim()
  const match = value.match(/^(.*\.(?:markdown|qmd|md))(?:#(.*))?$/i)
  return { path: match?.[1] ?? value, fragment: match?.[2] ?? '' }
}

function assetKey(path: string) {
  return normalizeLocalPath(path).replace(/^\.\//, '').toLowerCase()
}

function isInternalSessionAssetPath(root: string, targetPath: string): boolean {
  return Boolean(root) && isAssetInsideDirectory(`${root}/.moyue-assets`, targetPath)
}

export function isLocalMarkdownAssetPath(markdownPath: string, targetPath: string): boolean {
  return isAssetInsideDirectory(dirnameOf(markdownPath), targetPath)
}

function isAssetInsideDirectory(directory: string, targetPath: string): boolean {
  const root = directory.replace(/[\\/]$/, '')
  return Boolean(root) && assetKey(targetPath).startsWith(`${assetKey(root).replace(/\/$/, '')}/`)
}

function isImagePath(path: string) {
  return /\.(?:avif|bmp|gif|jiff?|jfif|jpe?g|png|svg|webp)$/i.test(path)
}

function imageMimeType(path: string) {
  const extension = path.split('.').pop()?.toLowerCase()
  return extension === 'svg' ? 'image/svg+xml' : ['jpg', 'jpeg', 'jif', 'jfif', 'jiff'].includes(extension ?? '') ? 'image/jpeg' : `image/${extension || 'png'}`
}

function clipboardImageExtension(mime: string) {
  switch (mime.split(';', 1)[0].toLowerCase()) {
    case 'image/jpeg': return 'jpg'
    case 'image/webp': return 'webp'
    case 'image/gif': return 'gif'
    case 'image/avif': return 'avif'
    case 'image/bmp': return 'bmp'
    case 'image/svg+xml': return 'svg'
    default: return 'png'
  }
}

function isSupportedRemoteImage(url: string) {
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:')
      && (host === 'mmbiz.qpic.cn' || host.endsWith('.xhscdn.com') || host === 'ci.xiaohongshu.com' || isQuarkImageUrl(url))
  } catch {
    return false
  }
}

async function scanDirectory(path: string): Promise<OpenedFile[]> {
  const paths: string[] = []
  const result: OpenedFile[] = []
  async function readBatch() {
    const batch = paths.splice(0)
    result.push(...await Promise.all(batch.map(async (filePath) => ({ path: filePath, source: await readTextFile(filePath) }))))
  }
  async function visit(directory: string) {
    const entries = await readDir(directory)
    for (const entry of entries) {
      const child = `${directory}/${entry.name}`
      if (entry.isDirectory && !['.git', 'node_modules', 'dist', 'build', '.idea', '.vscode'].includes(entry.name)) await visit(child)
      else if (!entry.isDirectory && /\.(md|markdown|qmd)$/i.test(entry.name)) {
        paths.push(child)
        if (paths.length === 8) await readBatch()
      }
    }
  }
  await visit(path)
  if (paths.length) await readBatch()
  return result
}

async function readFileStats(path: string): Promise<Pick<WorkspaceFile, 'size' | 'createdAt' | 'modifiedAt'>> {
  try {
    const info = await stat(path)
    return { size: info.size, createdAt: info.birthtime?.getTime() ?? undefined, modifiedAt: info.mtime?.getTime() ?? undefined }
  } catch {
    return {}
  }
}

async function moveRenamedMediaDirectory(path: string, nextPath: string, scanRoot: string, openDocuments: readonly OpenedFile[]): Promise<string | null> {
  const oldDirectory = dirnameOf(path)
  const nextDirectory = dirnameOf(nextPath)
  if (!oldDirectory || !nextDirectory) return null
  const oldStem = baseNameWithoutExtension(path)
  const nextStem = baseNameWithoutExtension(nextPath)
  if (!oldStem || !nextStem || (oldStem === nextStem && oldDirectory === nextDirectory)) return null
  const folders = [
    { old: `${oldDirectory}/.moyue-assets/${oldStem}-media`, next: `${nextDirectory}/.moyue-assets/${nextStem}-media`, oldReference: `.moyue-assets/${oldStem}-media/`, nextReference: `.moyue-assets/${nextStem}-media/` },
    { old: `${oldDirectory}/${oldStem}.assets`, next: `${nextDirectory}/${nextStem}.assets`, oldReference: `${oldStem}.assets/`, nextReference: `${nextStem}.assets/` },
    { old: `${oldDirectory}/${oldStem}_files`, next: `${nextDirectory}/${nextStem}_files`, oldReference: `${oldStem}_files/`, nextReference: `${nextStem}_files/` },
    { old: `${oldDirectory}/${oldStem}.files`, next: `${nextDirectory}/${nextStem}.files`, oldReference: `${oldStem}.files/`, nextReference: `${nextStem}.files/` },
  ]
  const moved: typeof folders = []
  try {
    const present = []
    for (const folder of folders) {
      if ((await stat(folder.old).catch(() => null))?.isDirectory) present.push(folder)
    }
    if (!present.length) return null
    const sources = openDocuments.filter(doc => doc.path !== path).map(doc => doc.source)
    const shared = await findSharedAssets(scanRoot, present.map(folder => folder.old), sources, nextPath)
    const source = await readTextFile(nextPath)
    const destinations = markdownMediaDestinations(source)
    const edits: { from: number; to: number; value: string }[] = []
    for (const folder of present) {
      if (shared.has(folder.old)) continue
      const references = destinations.filter(({ url }) => url.startsWith(folder.oldReference) || url.startsWith('./' + folder.oldReference))
      // Leave the directory where it is if a reference cannot be rewritten safely.
      const occurrences = decodeUrlPath(source).split(folder.oldReference).length - 1
      if (!references.length || occurrences !== references.length) continue
      const replacement = folder.nextReference.split('/').map(part =>
        encodeURIComponent(part).replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/')
      const changes = references.map(({ from, to }) => {
        const value = source.slice(from, to)
        return { from, to, value: value.replace(folder.oldReference, () => replacement) }
      })
      if (changes.some(edit => edit.value === source.slice(edit.from, edit.to))) continue
      await invoke('move_path_without_overwrite', { path: folder.old, nextPath: folder.next })
      moved.push(folder)
      edits.push(...changes)
    }
    if (!edits.length) return null
    let updated = source
    for (const { from, to, value } of edits.sort((a, b) => b.from - a.from)) {
      updated = updated.slice(0, from) + value + updated.slice(to)
    }
    await writeMarkdownFile(nextPath, updated, source)
    return updated
  } catch (error) {
    for (const folder of moved.reverse()) {
      try { await invoke('move_path_without_overwrite', { path: folder.next, nextPath: folder.old }) }
      catch (rollback) { console.warn('媒体目录恢复失败', folder.next, rollback) }
    }
    console.warn('文档已重命名，媒体目录未能同步改名', error)
    return null
  }
}

function baseNameWithoutExtension(path: string) {
  const name = path.replace(/\\/g, '/').split('/').pop() ?? ''
  return name.replace(/\.[^.]+$/, '')
}

// Only remove a staged file after the new Markdown is on disk. A failed scan
// leaves the asset intact, including when a sibling is unreadable.
export async function cleanupEditorAssets(path: string, urls: string[], openSources: string[], scanRoot = dirnameOf(path)) {
  const candidates = new Map(urls.map(url => [managedAssetPath(path, url), url]))
  const shared = await findSharedAssets(scanRoot, [...candidates.keys()], openSources)
  for (const [file, url] of candidates) {
    if (!shared.has(file)) await removeMarkdownAsset(path, url)
  }
  return candidates.size - shared.size
}
