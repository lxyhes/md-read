// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { createPinia } from 'pinia'
import { createApp, nextTick } from 'vue'
import App from './App.vue'
import { openMarkdownFile } from './fileService'
import { loadKnowledgeConversations } from './persistence'
import { useReaderStore } from './stores/reader'

vi.mock('./startup', () => ({ startupStylesReady: Promise.resolve() }))
vi.mock('./fileService', async importOriginal => ({
  ...await importOriginal<typeof import('./fileService')>(),
  openMarkdownFile: vi.fn(),
  saveExportFile: vi.fn().mockResolvedValue('saved.md'),
}))

it('preserves the migrated source and cites its new location when a pending answer is saved', async () => {
  const source = '重试次数为三次。'
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path: 'draft.md', source }], { persist: false })
  const original = store.documents[0]
  localStorage.setItem('moyue:knowledge-documents', JSON.stringify([original.id]))
  localStorage.setItem('moyue:ai-settings', JSON.stringify({ enabled: true }))
  let resolveResponse!: (response: Response) => void
  const response = new Promise<Response>(resolve => { resolveResponse = resolve })
  const fetch = vi.fn(() => response)
  vi.stubGlobal('fetch', fetch)

  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('.save-pasted-button')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('.workspace-rail button[title="AI 知识库"]')!.click()
    await nextTick()
    const input = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="询问知识库"]')!
    input.value = '重试次数是多少？'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    input.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())

    host.querySelector<HTMLButtonElement>('button[aria-label="当前阅读"]')!.click()
    await nextTick()
    host.querySelector<HTMLButtonElement>('.save-pasted-button')!.click()
    await vi.waitFor(async () => {
      const [conversation] = await loadKnowledgeConversations()
      expect(store.documents[0].path).toBe('saved.md')
      expect(conversation.sourceIds).toEqual([store.documents[0].id])
    })

    const content = JSON.stringify({ claims: [{ text: '可以重试三次。', sources: [1] }], insufficient: false })
    resolveResponse(Response.json({ message: { content } }))
    await vi.waitFor(async () => {
      const [conversation] = await loadKnowledgeConversations()
      const renamed = store.documents[0]
      expect(conversation.sourceIds).toEqual([renamed.id])
      expect(conversation.messages).toHaveLength(2)
      expect(conversation.messages[1].content).toBe('• 可以重试三次。 [1]')
      expect(conversation.messages[1].citations[0]).toMatchObject({
        documentId: renamed.id,
        documentPath: renamed.path,
        regionId: renamed.regions[0].id,
        excerpt: source,
      })
    })
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
    vi.unstubAllGlobals()
  }
})

it('answers what it can do without selected sources or a model request', async () => {
  localStorage.clear()
  const pinia = createPinia()
  vi.spyOn(useReaderStore(pinia), 'bootstrap').mockResolvedValue()
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('.workspace-rail button[title="AI 知识库"]')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('.workspace-rail button[title="AI 知识库"]')!.click()
    await nextTick()
    const input = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="询问知识库"]')!
    const send = host.querySelector<HTMLButtonElement>('button[aria-label="发送问题"]')!
    input.value = '这份资料能解决什么问题？'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(send.disabled).toBe(true)

    input.value = '你可以帮助我解决什么问题？'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.waitFor(() => expect(send.disabled).toBe(false))
    send.click()
    await vi.waitFor(() => expect(host.querySelector('.knowledge-message.is-assistant')?.textContent).toContain('把相关片段归纳成要点'), { timeout: 5_000 })
    expect(host.querySelector('.knowledge-citations')).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
    vi.unstubAllGlobals()
  }
})

it('clarifies an ambiguous review and only sends the named article for evaluation', async () => {
  localStorage.clear()
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([
    { path: '创业.md', source: '# 创业\n\n先验证有没有人愿意付钱。' },
    { path: '墨阅.md', source: '# 墨阅\n\n支持全文搜索。' },
  ], { persist: false })
  localStorage.setItem('moyue:knowledge-documents', JSON.stringify(store.documents.map(document => document.id)))
  localStorage.setItem('moyue:ai-settings', JSON.stringify({ enabled: true }))
  const fetch = vi.fn(async (_url: string, _request: RequestInit) => Response.json({ message: {
    content: JSON.stringify({ claims: [{ text: '建议可操作，因为文章给出了付费验证方法。', sources: [2] }], insufficient: false }),
  } }))
  vi.stubGlobal('fetch', fetch)
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('.save-pasted-button')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('.workspace-rail button[title="AI 知识库"]')!.click()
    const submit = async (question: string) => {
      const input = await vi.waitFor(() => {
        const field = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="询问知识库"]')
        expect(field).not.toBeNull()
        return field!
      })
      input.value = question
      input.dispatchEvent(new Event('input', { bubbles: true }))
      const send = host.querySelector<HTMLButtonElement>('button[aria-label="发送问题"]')!
      await vi.waitFor(() => expect(send.disabled).toBe(false))
      send.click()
    }
    await submit('你感觉这篇文章怎么样')
    await vi.waitFor(async () => expect((await loadKnowledgeConversations())[0].messages.at(-1)?.content).toContain('你想评价哪一篇'))
    expect(fetch).not.toHaveBeenCalled()

    await submit('请评价《创业》')
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    const body = JSON.parse(fetch.mock.calls[0][1].body as string)
    expect(body.messages[0].content).toContain('直接给出基于本轮片段的评价')
    expect(body.messages.at(-1).content).toContain('先验证有没有人愿意付钱')
    expect(body.messages.at(-1).content).not.toContain('支持全文搜索')
    await vi.waitFor(async () => expect((await loadKnowledgeConversations())[0].messages).toHaveLength(4))

    fetch.mockResolvedValueOnce(Response.json({ message: {
      content: JSON.stringify({ claims: [{ text: '文章介绍如何验证创业需求。', sources: [1] }], insufficient: false }),
    } }))
    await submit('「创业.md」讲了什么？')
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    const overview = JSON.parse(fetch.mock.calls[1][1].body as string)
    expect(overview.think).toBe(false)
    expect(overview.messages).toHaveLength(2)
    expect(overview.messages[1].content).toContain('先验证有没有人愿意付钱')
    expect(overview.messages[1].content).not.toContain('"context":')
    await vi.waitFor(async () => expect((await loadKnowledgeConversations())[0].messages.at(-1)?.content).toBe('• 文章介绍如何验证创业需求。 [1]'))
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
    vi.unstubAllGlobals()
  }
})

it('shows the Ollama preset before installation without replacing a saved model', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path: 'guide.md', source: '使用手册' }], { persist: false })
  localStorage.setItem('moyue:ai-settings', JSON.stringify({ provider: 'ollama', model: 'custom-model' }))
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ models: [] }))
    .mockResolvedValueOnce(Response.json({ models: [{ name: 'gemma4:e2b' }, { name: 'custom-model' }] }))
  vi.stubGlobal('fetch', fetch)
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('.save-pasted-button')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('.workspace-rail button[title="设置"]')!.click()
    const settings = await vi.waitFor(() => {
      const card = host.querySelector('.ai-settings-card')
      expect(card).not.toBeNull()
      return card!
    })
    const read = settings.querySelector<HTMLButtonElement>('.ai-model-picker button')!
    expect(settings.textContent).toContain('ollama pull gemma4:e2b')
    read.click()
    await vi.waitFor(() => expect(settings.textContent).toContain('gemma4:e2b · 未安装'))
    read.click()
    await vi.waitFor(() => expect(settings.textContent).toContain('gemma4:e2b · 已安装'))
    expect(settings.querySelector('.ai-model-picker')?.textContent).toContain('custom-model')
    expect(settings.textContent).not.toContain('ollama pull gemma4:e2b')
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
    vi.unstubAllGlobals()
  }
})

it('switches to a listed OpenAI-compatible model and allows manual entry when listing fails', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path: 'guide.md', source: '使用手册' }], { persist: false })
  localStorage.setItem('moyue:ai-settings', JSON.stringify({
    enabled: true, provider: 'openai-compatible', baseUrl: 'https://example.test/v1/chat/completions', model: 'qwen2.5:7b',
  }))
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ data: [{ id: 'qwen2.5:7b' }, { id: 'model-b' }] }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
  vi.stubGlobal('fetch', fetch)

  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('.reader-page')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('.workspace-rail button[title="AI 知识库"]')!.click()
    await nextTick()
    host.querySelector<HTMLButtonElement>('.knowledge-model-trigger')!.click()
    const modelButton = () => host.querySelector<HTMLButtonElement>('.knowledge-model-name')
    await vi.waitFor(() => expect(modelButton()?.textContent).toContain('qwen2.5:7b'))
    modelButton()!.click()

    const options = () => host.querySelectorAll<HTMLButtonElement>('.knowledge-model-list button')
    await vi.waitFor(() => expect(options()).toHaveLength(2))
    expect(fetch).toHaveBeenCalledWith('https://example.test/v1/models', expect.any(Object))
    expect(options()[0].getAttribute('aria-current')).toBe('true')
    options()[1].click()
    await vi.waitFor(() => expect(modelButton()?.textContent).toContain('model-b'))
    expect(document.activeElement).toBe(modelButton())

    modelButton()!.click()
    await vi.waitFor(() => expect(host.querySelector('.knowledge-model-editor [role="status"]')?.textContent).toContain('可手动输入'))
    const input = host.querySelector<HTMLInputElement>('.knowledge-model-edit input')!
    input.value = 'custom-model'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await vi.waitFor(() => expect(modelButton()?.textContent).toContain('custom-model'))
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
    vi.unstubAllGlobals()
  }
})

it('filters sources, preserves the draft and opens cited evidence in local mode', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([
    { path: 'ops/guide.md', source: '重试次数为三次。' },
    { path: 'archive/guide.md', source: '重试次数为十次。' },
  ], { persist: false })
  localStorage.setItem('moyue:ai-settings', JSON.stringify({ enabled: true, provider: 'openai-compatible' }))
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)

  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('.reader-page')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('.workspace-rail button[title="AI 知识库"]')!.click()
    const sourcesTrigger = () => host.querySelector<HTMLButtonElement>('.knowledge-source-trigger')!
    await vi.waitFor(() => expect(sourcesTrigger()?.disabled).toBe(false))

    const input = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="询问知识库"]')!
    input.value = '重试次数是多少？'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const addTrigger = () => host.querySelector<HTMLButtonElement>('button[aria-label="添加内容"]')!
    addTrigger().click()
    await vi.waitFor(() => expect(host.querySelector('.knowledge-add-actions')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('.knowledge-add-actions button:nth-child(2)')!.click()
    const filter = () => host.querySelector<HTMLInputElement>('input[aria-label="筛选资料"]')!
    await vi.waitFor(() => expect(filter()).not.toBeNull())
    filter().value = 'ops guide'
    filter().dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    const checkboxes = host.querySelectorAll<HTMLInputElement>('.knowledge-scope-list input[type="checkbox"]')
    expect(checkboxes).toHaveLength(1)
    checkboxes[0].click()
    await vi.waitFor(() => expect(sourcesTrigger().textContent).toContain('1 篇'))
    expect(input.value).toBe('重试次数是多少？')
    sourcesTrigger().click()

    host.querySelector<HTMLButtonElement>('.knowledge-model-trigger')!.click()
    const reasoning = () => host.querySelector<HTMLInputElement>('#knowledge-reasoning-range')!
    await vi.waitFor(() => expect(reasoning()).not.toBeNull())
    reasoning().value = '2'
    reasoning().dispatchEvent(new Event('input', { bubbles: true }))
    await vi.waitFor(() => expect(reasoning().getAttribute('aria-valuetext')).toBe('中'))
    const high = Array.from(host.querySelectorAll<HTMLButtonElement>('.knowledge-reasoning-ticks button')).find(button => button.textContent === '高')!
    high.click()
    await vi.waitFor(() => expect(reasoning().getAttribute('aria-valuetext')).toBe('高'))
    host.querySelector<HTMLButtonElement>('button[aria-label="恢复自动推理"]')!.click()
    await vi.waitFor(() => expect(reasoning().value).toBe('0'))
    expect(document.activeElement).toBe(reasoning())
    const localMode = () => host.querySelector<HTMLInputElement>('input[name="knowledge-answer-mode"][value="local"]')!
    await vi.waitFor(() => expect(localMode()).not.toBeNull())
    localMode().click()
    await vi.waitFor(() => expect(localStorage.getItem('moyue:knowledge-answer-mode')).toBe('local'))
    input.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))

    const citation = () => host.querySelector<HTMLButtonElement>('.knowledge-inline-citation')!
    await vi.waitFor(() => expect(citation()).not.toBeNull(), { timeout: 4_000 })
    expect(fetch).not.toHaveBeenCalled()
    expect(host.querySelector('.knowledge-message.is-assistant')?.textContent).toContain('重试次数为三次。')
    expect(host.querySelector('.knowledge-message.is-assistant')?.textContent).not.toContain('重试次数为十次。')
    citation().click()
    await vi.waitFor(() => expect(host.querySelector('.knowledge-citation-panel mark')?.textContent).toBe('重试次数为三次。'))
    expect(citation().getAttribute('aria-expanded')).toBe('true')
    expect(host.querySelector('.knowledge-ask')).not.toBeNull()
    const closePreview = host.querySelector<HTMLButtonElement>('button[aria-label="关闭原文预览"]')!
    expect(document.activeElement).toBe(closePreview)
    closePreview.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await vi.waitFor(() => expect(host.querySelector('.knowledge-citation-panel')).toBeNull())
    expect(document.activeElement).toBe(citation())

    input.value = '待发送的追问'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const previous = store.currentDocumentId
    const transcript = host.querySelector<HTMLElement>('.knowledge-transcript')!
    transcript.scrollTop = 127
    citation().click()
    await vi.waitFor(() => expect(host.querySelector('.knowledge-citation-panel')).not.toBeNull())
    const locate = host.querySelector<HTMLButtonElement>('.knowledge-citation-panel-actions button')!
    locate.focus()
    locate.click()
    await vi.waitFor(() => expect(host.querySelector('.reader-page .citation-target')?.textContent).toContain('重试次数为三次。'))
    const sourceId = store.currentDocumentId!
    const before = store.progress[sourceId]
    host.querySelector('.reader-viewport')!.dispatchEvent(new Event('scroll'))
    await new Promise(resolve => setTimeout(resolve, 450))
    expect(store.progress[sourceId]).toBe(before)
    host.querySelector<HTMLButtonElement>('.citation-return button')!.click()
    await vi.waitFor(() => expect(host.querySelector('.reader-page')).toBeNull())
    expect(store.currentDocumentId).toBe(previous)
    expect(transcript.scrollTop).toBe(127)
    expect(document.activeElement).toBe(locate)
    expect(host.querySelector('textarea[aria-label="询问知识库"]')).toBe(input)
    expect(input.value).toBe('待发送的追问')
    host.querySelector<HTMLButtonElement>('button[aria-label="关闭原文预览"]')!.click()
    await nextTick()
    vi.mocked(openMarkdownFile).mockResolvedValueOnce([{ path: 'attachment.md', source: '新资料。' }])
    addTrigger().click()
    await vi.waitFor(() => expect(host.querySelector('.knowledge-add-actions')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('.knowledge-add-actions button')!.click()
    await vi.waitFor(async () => {
      const [conversation] = await loadKnowledgeConversations()
      const attachment = store.documents.find(document => document.path === 'attachment.md')
      expect(attachment).toBeDefined()
      expect(conversation.sourceIds).toContain(attachment!.id)
      expect(sourcesTrigger().textContent).toContain('2 篇')
    })
    expect(host.querySelector('.knowledge-ask')).not.toBeNull()
    expect(input.value).toBe('待发送的追问')
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
    vi.unstubAllGlobals()
  }
})

it('runs a plugin from the add menu for one question without changing tool defaults', async () => {
  const excerpt = '备份保留七天。'
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  await store.addOpenedFiles([{ path: 'ops.md', source: excerpt }], { persist: false })
  localStorage.setItem('moyue:knowledge-documents', JSON.stringify([store.documents[0].id]))
  localStorage.setItem('moyue:ai-settings', JSON.stringify({ enabled: true, provider: 'openai-compatible' }))
  const answer = JSON.stringify({ claims: [{ text: excerpt, citations: [1] }], insufficient: false })
  const plan = JSON.stringify({ tool_calls: [{ id: 'read', name: 'read_file', arguments: { path: 'ops.md' } }] })
  const fetch = vi.fn(async (_url: string, _options: RequestInit) => Response.json({ choices: [{ message: { content: answer } }] }))
  fetch.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: plan } }] }))
  vi.stubGlobal('fetch', fetch)

  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.querySelector('.reader-page')).not.toBeNull())
    host.querySelector<HTMLButtonElement>('.workspace-rail button[title="AI 知识库"]')!.click()
    const add = () => host.querySelector<HTMLButtonElement>('button[aria-label="添加内容"]')!
    await vi.waitFor(() => expect(add()?.disabled).toBe(false))
    add().click()
    const plugin = () => Array.from(host.querySelectorAll<HTMLButtonElement>('.knowledge-add-section button')).find(button => button.textContent?.includes('读取资料原文'))!
    await vi.waitFor(() => expect(plugin()).toBeDefined())
    plugin().click()
    await vi.waitFor(() => expect(host.querySelector('button[aria-label="移除读取资料原文"]')).not.toBeNull())
    expect(plugin().getAttribute('aria-pressed')).toBe('true')
    add().click()

    const input = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="询问知识库"]')!
    const submit = (question: string) => {
      input.value = question
      input.dispatchEvent(new Event('input', { bubbles: true }))
      return nextTick(() => input.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    }
    await submit('备份保留几天？')
    await vi.waitFor(() => expect(host.querySelector('.knowledge-tools-used')?.textContent).toContain('读取资料原文'))
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[1][1].body).toContain(`工具「读取资料原文」结果：`)
    expect(host.querySelector('.knowledge-turn-tools')).toBeNull()
    expect(localStorage.getItem('moyue:tool-settings')).toBeNull()
    const [conversation] = await loadKnowledgeConversations()
    expect(conversation.messages.at(-1)?.toolsUsed).toEqual(['读取资料原文'])

    await vi.waitFor(() => expect(add().disabled).toBe(false))
    await submit('备份保留几天？')
    await vi.waitFor(() => expect(host.querySelectorAll('article.knowledge-message.is-assistant')).toHaveLength(2))
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(host.querySelectorAll('.knowledge-tools-used')).toHaveLength(1)
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
    vi.unstubAllGlobals()
  }
})
