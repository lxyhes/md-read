// @vitest-environment happy-dom
import { invoke } from '@tauri-apps/api/core'
import { EditorView } from '@codemirror/view'
import { createPinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp } from 'vue'
import App from './App.vue'
import { useReaderStore } from './stores/reader'

vi.mock('./startup', () => ({ startupStylesReady: Promise.resolve() }))
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: vi.fn(),
}))

let unmount = () => {}
const ignoreSynchronousSelectionChange = (event: Event) => event.stopImmediatePropagation()
afterEach(() => {
  unmount()
  document.removeEventListener('selectionchange', ignoreSynchronousSelectionChange, true)
  document.body.replaceChildren()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('drops a browser image after the hit Markdown block and undoes the insertion in one step', async () => {
  document.addEventListener('selectionchange', ignoreSynchronousSelectionChange, true)
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const fence = ['~~~sh', 'echo before', '~~~'].join('\n')
  const source = '开头\n\n' + fence + '\n\n照片之后'
  await store.addOpenedFiles([{ path: 'drop-photo.md', source }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  unmount = () => app.unmount()
  const edit = await vi.waitFor(() => {
    const button = [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === '编辑')
    expect(button).toBeDefined()
    return button!
  })
  edit.click()
  const editor = await vi.waitFor(() => {
    const element = host.querySelector<HTMLElement>('.reader-column .cm-editor')
    expect(element).not.toBeNull()
    return EditorView.findFromDOM(element!)!
  })
  const hit = vi.spyOn(editor, 'posAtCoords').mockReturnValue(source.indexOf('echo before') + 2)
  const transfer = new DataTransfer()
  transfer.items.add(new File([new Uint8Array([1, 2, 3])], 'photo.png', { type: 'image/png' }))
  try {
    editor.dispatch({ selection: { anchor: 1 }, userEvent: 'select.keyboard' })
    expect(editor.dom.classList.contains('has-caret-glide')).toBe(true)
    editor.dispatch({ selection: { anchor: 2 }, userEvent: 'select.pointer' })
    expect(editor.dom.classList.contains('has-caret-glide')).toBe(false)
    const drop = new MouseEvent('drop', { bubbles: true, cancelable: true, clientX: 90, clientY: 130 })
    Object.defineProperty(drop, 'dataTransfer', { value: transfer })
    editor.contentDOM.dispatchEvent(drop)
    expect(hit).toHaveBeenCalled()
    await vi.waitFor(() => expect(editor.state.doc.toString()).toBe(
      '开头\n\n' + fence + '\n\n![photo.png](data:image/png;base64,AQID)\n\n照片之后',
    ))
    await vi.waitFor(() => expect(host.querySelector('.is-dropped-photo img')?.getAttribute('alt')).toBe('photo.png'))
    editor.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(editor.state.doc.toString()).toBe(source))
  } finally { hit.mockRestore() }
})

it('saves a selected SQL language on the opening fence of a CRLF document', async () => {
  document.addEventListener('selectionchange', ignoreSynchronousSelectionChange, true)
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const body = 'INSERT INTO demo VALUES (1);'
  const source = ['# Test', '', '```', body, '```'].join('\r\n')
  await store.addOpenedFiles([{ path: 'save-sql-language.md', source }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  unmount = () => app.unmount()
  const button = (label: string) => [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === label)
  await vi.waitFor(() => expect(button('编辑')).toBeDefined())
  button('编辑')!.click()

  const trigger = () => host.querySelector<HTMLButtonElement>('.live-code-language-trigger')
  await vi.waitFor(() => expect(trigger()).not.toBeNull())
  trigger()!.click()
  const search = host.querySelector<HTMLInputElement>('.live-code-language-search')!
  search.value = 'sql'
  search.dispatchEvent(new Event('input'))
  const sql = [...host.querySelectorAll<HTMLElement>('.live-code-language-options [role="option"]')]
    .find(option => option.textContent === 'sql')!
  sql.click()

  window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true }))
  await vi.waitFor(() => {
    expect(store.currentDocument?.source).toBe(source.replace('```', '```sql'))
    expect(store.currentDocument?.regions.find(region => region.type === 'code')).toMatchObject({
      metadata: { language: 'sql' }, textContent: body,
    })
  })
})

it.each([
  { eol: '\n', typewriterMode: false },
  { eol: '\r\n', typewriterMode: false },
  { eol: '\n', typewriterMode: true },
])('aligns an edit outline jump to the top with $eol line endings and typewriter mode $typewriterMode', async ({ eol, typewriterMode }) => {
  document.addEventListener('selectionchange', ignoreSynchronousSelectionChange, true)
  localStorage.setItem('moyue:advanced-settings', JSON.stringify({ typewriterMode }))
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const chapter = '四、构建企业产品咨询智能体 07:01'
  const source = [
    '6）上传文档实现精准检索 05:58', '',
    '- 1) 上传文档', '- 2) 检查结果', '',
    '![上一节截图](previous.png)', '', chapter, '',
    '1. 创建智能体并命名 07:16',
  ].join(eol)
  await store.addOpenedFiles([{ path: 'timestamped-outline.md', source }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  unmount = () => app.unmount()
  const button = (label: string) => [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === label)
  await vi.waitFor(() => expect(button('编辑')).toBeDefined())
  button('编辑')!.click()
  const editor = await vi.waitFor(() => {
    const element = host.querySelector<HTMLElement>('.reader-column .cm-editor')
    expect(element).not.toBeNull()
    return EditorView.findFromDOM(element!)!
  })
  const target = [...host.querySelectorAll<HTMLButtonElement>('#editor-draft-outline .outline-heading-button')]
    .find(item => item.getAttribute('aria-label') === chapter)!
  expect(target.querySelector('.outline-time')).not.toBeNull()
  const resizeCallbacks = new Set<() => void>()
  vi.stubGlobal('ResizeObserver', class {
    constructor(private notify: () => void) {}
    observe(element: Element) { if (element === editor.contentDOM) resizeCallbacks.add(this.notify) }
    disconnect() { resizeCallbacks.delete(this.notify) }
  })
  const scroller = editor.scrollDOM
  Object.defineProperties(scroller, { clientHeight: { value: 600 }, scrollHeight: { value: 2000 } })
  scroller.getBoundingClientRect = () => new DOMRect(0, 100, 900, 600)
  let titleTop = 216
  const anchorY = () => titleTop - scroller.scrollTop
  vi.spyOn(editor, 'coordsAtPos').mockImplementation(() => new DOMRect(0, 100 + anchorY(), 10, 24))
  vi.spyOn(scroller, 'scrollTo').mockImplementation((options?: ScrollToOptions | number) => {
    if (typeof options === 'object' && options.top !== undefined) scroller.scrollTop = options.top
  })
  scroller.scrollTop = 120
  target.click()

  const anchor = editor.state.selection.main.head
  expect(editor.state.doc.lineAt(anchor).text.trim()).toBe(chapter)
  expect(anchor).toBe(source.indexOf(chapter))
  await vi.waitFor(() => expect(anchorY()).toBe(16), { timeout: 500 })

  // A later paint measures the image above the selected title at its full height.
  titleTop += 420
  resizeCallbacks.forEach(notify => notify())
  await vi.waitFor(() => expect(anchorY()).toBe(16), { timeout: 500 })

  scroller.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 50 }))
  scroller.scrollTop += 50
  const manualPosition = scroller.scrollTop
  titleTop += 70
  resizeCallbacks.forEach(notify => notify())
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  expect(scroller.scrollTop).toBe(manualPosition)
})

it('creates a JSON block in prose and pastes raw JSON inside a fence', async () => {
  document.addEventListener('selectionchange', ignoreSynchronousSelectionChange, true)
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path: 'paste-json.md', source: '说明\n源码' }], { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  unmount = () => app.unmount()
  const edit = await vi.waitFor(() => {
    const button = [...host.querySelectorAll<HTMLButtonElement>('.reader-edit-actions button')].find(item => item.textContent?.trim() === '编辑')
    expect(button).toBeDefined()
    return button!
  })
  edit.click()
  const editor = await vi.waitFor(() => {
    const element = host.querySelector<HTMLElement>('.reader-column .cm-editor')
    expect(element).not.toBeNull()
    return EditorView.findFromDOM(element!)!
  })
  const paste = (anchor: number, head = anchor) => {
    editor.dispatch({ selection: { anchor, head } })
    const clipboard = new DataTransfer()
    clipboard.setData('text/plain', '{"a":1}')
    editor.contentDOM.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, cancelable: true, bubbles: true }))
  }
  paste(2)
  const formatted = '{\n  "a": 1\n}'
  const withFence = `说明\n\`\`\`json\n${formatted}\n\`\`\`\n\n源码`
  await vi.waitFor(() => expect(editor.state.doc.toString()).toBe(withFence))

  const start = withFence.indexOf(formatted)
  paste(start, start + formatted.length)
  await vi.waitFor(() => expect(editor.state.doc.toString()).toBe(withFence.replace(formatted, '{"a":1}')))
})

it('shows the first Obsidian image immediately in both editors', async () => {
  document.addEventListener('selectionchange', ignoreSynchronousSelectionChange, true)
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const images = ['Pasted image 20260713105544.png', 'Pasted image 20260713105614.png']
  const source = images.map(image => `![[${image}]]`).join('\n\n')
  await store.addOpenedFiles(['comparison', 'primary'].map(name => ({
    path: `first-image-${name}.md`, source,
    assets: Object.fromEntries(images.map((image, index) => [image, `blob:${name}-${index}`])),
  })), { persist: false })
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  unmount = () => app.unmount()

  const click = async (selector: string, label: string) => {
    const button = await vi.waitFor(() => {
      const match = [...host.querySelectorAll<HTMLButtonElement>(selector)].find(item => item.textContent?.trim() === label)
      expect(match).toBeDefined()
      return match!
    })
    button.click()
  }
  await click('.reader-edit-actions button', '编辑')
  await click('.editor-document-actions button', '双编辑')

  await vi.waitFor(() => {
    for (const [selector, name] of [['.reader-column', 'primary'], ['.second-document-pane', 'comparison']]) {
      const editor = host.querySelector<HTMLElement>(`${selector} .cm-editor`)
      expect(editor).not.toBeNull()
      expect(EditorView.findFromDOM(editor!)?.state.selection.main.head).toBe(0)
      const previews = [...editor!.querySelectorAll('.live-preview-widget img')].map(img => img.getAttribute('src'))
      expect(previews).toEqual([`blob:${name}-0`, `blob:${name}-1`])
    }
  })
})

it.each([
  { kind: 'files', comparison: false },
  { kind: 'native', comparison: false },
  { kind: 'html', comparison: false },
  { kind: 'files', comparison: true },
] as const)('pastes an image from $kind into the editor selection (comparison: $comparison)', async ({ kind, comparison }) => {
  // Happy DOM fires selectionchange during CodeMirror's synchronous view update.
  document.addEventListener('selectionchange', ignoreSynchronousSelectionChange, true)
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXFcAAAAASUVORK5CYII='
  const bytes = Uint8Array.from(atob(png), character => character.charCodeAt(0))
  const clipboard = new DataTransfer()
  if (kind === 'files') {
    Object.defineProperty(clipboard, 'files', { value: [new File([bytes], 'image.png', { type: 'image/png' })] })
  } else if (kind === 'native') {
    clipboard.setData('text/html', '<img src="blob:https://example.com/image">')
    vi.mocked(invoke).mockResolvedValue({ bytes: [...bytes], mime: 'image/png' })
  } else {
    clipboard.setData('text/html', '<img src="https://example.com/image.png">')
  }

  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const documentToEdit = { path: `paste-test-${kind}${comparison ? '-comparison' : ''}.md`, source: '之前\n替换\n之后' }
  await store.addOpenedFiles(comparison ? [documentToEdit, { path: 'paste-test-primary.md', source: '# 主文档' }] : [documentToEdit], { persist: false })
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  unmount = () => app.unmount()
  const edit = await vi.waitFor(() => {
    const button = [...host.querySelectorAll('.reader-edit-actions button')].find(item => item.textContent?.trim() === '编辑') as HTMLButtonElement | undefined
    expect(button).toBeDefined()
    return button!
  })
  edit.click()
  if (comparison) {
    const dualEdit = await vi.waitFor(() => {
      const button = [...host.querySelectorAll<HTMLButtonElement>('.editor-document-actions button')].find(item => item.textContent?.trim() === '双编辑')
      expect(button).toBeDefined()
      return button!
    })
    dualEdit.click()
  }
  const editor = await vi.waitFor(() => {
    const element = host.querySelector<HTMLElement>(comparison ? '.second-document-pane .cm-editor' : '.reader-column .cm-editor')
    expect(element).not.toBeNull()
    return EditorView.findFromDOM(element!)!
  })
  editor.dispatch({ selection: { anchor: 3, head: 5 } })

  editor.contentDOM.dispatchEvent(new ClipboardEvent('paste', { clipboardData: clipboard, cancelable: true, bubbles: true }))

  const markdown = kind === 'html' ? '![](https://example.com/image.png)' : `![剪贴板图片](data:image/png;base64,${png})`
  await vi.waitFor(() => expect(editor.state.doc.toString()).toBe(`之前\n${markdown}\n之后`))
  if (comparison) await verifySharedEditingGestures(host, editor)
  expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === 'read_clipboard_image')).toHaveLength(kind === 'native' ? 1 : 0)
})

async function verifySharedEditingGestures(host: HTMLElement, comparison: EditorView) {
  const primary = EditorView.findFromDOM(host.querySelector<HTMLElement>('.reader-column .cm-editor')!)!
  expect(primary.state.doc.toString()).toBe('# 主文档')
  expect(host.querySelectorAll('.document-editor-surface')).toHaveLength(2)
  expect(host.querySelectorAll('.editor-menu-bar')).toHaveLength(1)
  expect(host.querySelector('.second-document-pane .editor-statusbar')).not.toBeNull()
  expect(host.querySelector('.second-document-pane .second-document-activate')).toBeNull()
  const keydown = (editor: EditorView, key: string, modifiers: KeyboardEventInit = {}) =>
    editor.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers }))

  for (const editor of [primary, comparison]) {
    const list = '1. 第一条'
    editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: list }, selection: { anchor: list.length } })
    await vi.waitFor(() => expect(editor.state.doc.toString()).toBe(list))
    keydown(editor, 'Enter')
    expect(editor.state.doc.toString()).toBe(`${list}\n2. `)
    keydown(editor, 'Tab')
    expect(editor.state.doc.toString()).toBe(`${list}\n2.   `)
    keydown(editor, '[')
    expect(editor.state.doc.toString()).toBe(`${list}\n2.   []`)
    keydown(editor, ']')
    expect(editor.state.selection.main.head).toBe(editor.state.doc.length)
  }

  const primarySource = primary.state.doc.toString()
  comparison.dispatch({ selection: { anchor: 3, head: 6 } })
  comparison.dom.parentElement!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  const bold = await vi.waitFor(() => {
    const item = document.body.querySelector<HTMLButtonElement>('.editor-context-menu button[aria-label="粗体"]')
    expect(item).not.toBeNull()
    return item!
  })
  bold.click()
  expect(comparison.state.doc.toString()).toBe('1. **第一条**\n2.   []')
  expect(primary.state.doc.toString()).toBe(primarySource)
  host.querySelector('.second-document-pane')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  comparison.dispatch({ selection: { anchor: 5, head: 8 } })
  host.querySelector<HTMLButtonElement>('.editor-menu-trigger[data-menu-trigger="格式"]')!.click()
  const toolbarBold = await vi.waitFor(() => {
    const button = [...document.querySelectorAll<HTMLButtonElement>('[role="menu"][aria-label="格式"] button')].find(item => item.textContent?.includes('粗体'))
    expect(button).toBeDefined()
    return button!
  })
  toolbarBold.click()
  expect(comparison.state.doc.toString()).toBe('1. 第一条\n2.   []')
  expect(primary.state.doc.toString()).toBe(primarySource)
  const comparisonSurface = comparison.dom.closest('.markdown-editor')!
  const primarySurface = primary.dom.closest('.markdown-editor')!
  const handled = !keydown(comparison, '/', { ctrlKey: true })
  const workspace = comparisonSurface.closest('.editor-workspace')!
  await vi.waitFor(() => expect({
    handled,
    mode: workspace.classList.contains('editor-mode-write'),
    live: comparisonSurface.classList.contains('is-live'),
    source: comparison.state.doc.toString(),
  }).toEqual({ handled: true, mode: true, live: false, source: '1. 第一条\n2.   []' }))
  expect(primarySurface.classList.contains('is-live')).toBe(true)
  expect(EditorView.findFromDOM(comparison.dom)).toBe(comparison)
}
