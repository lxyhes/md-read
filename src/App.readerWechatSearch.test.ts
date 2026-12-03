// @vitest-environment happy-dom
import { invoke, isTauri } from '@tauri-apps/api/core'
import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { createApp } from 'vue'
import App from './App.vue'
import { parseMarkdown } from './parser'
import { useReaderStore } from './stores/reader'

vi.mock('./startup', () => ({ startupStylesReady: Promise.resolve() }))
vi.mock('@tauri-apps/api/core', async importOriginal => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  isTauri: vi.fn(() => false),
  invoke: vi.fn(async (_command: string, args?: { action?: string }) => args?.action === 'fill-draft' ? 'filled' : null),
}))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }))

it('opens the chosen AI with the clicked WeChat article term as a search draft', async () => {
  const prose = '我电脑里同时装着 Claude Code** 、Codex。\n\nMagpie** 做的事很直接。\n\n**正常加粗** 和 `Ollama**`。\n\nTermux\\*\\* 是原样文字。'
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  await store.addOpenedFiles([{
    path: 'article.md',
    source: '# 示例\n\n![](https://wx.qlogo.cn/example.png)\n\n' + prose,
  }], { persist: false })

  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const buttons = () => [...host.querySelectorAll<HTMLButtonElement>('button.wechat-search-term')]
    await vi.waitFor(() => expect(buttons().map(button => button.textContent)).toEqual(['Claude Code', 'Magpie']))
    expect(host.querySelector('.reader-content strong')?.textContent).toBe('正常加粗')
    expect(host.querySelector('.reader-content code')?.textContent).toBe('Ollama**')
    expect(host.querySelector('.reader-content')?.textContent).toContain('Termux** 是原样文字')
    expect(parseMarkdown('plain.md', prose).regions.map(region => region.html).join('')).not.toContain('wechat-search-term')

    const searchIcon = buttons()[0].querySelector<HTMLElement>('[data-icon="search"]')
    expect(searchIcon).not.toBeNull()
    searchIcon!.click()
    const getModelButton = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('.ai-web-menu .ai-web-option')]
      .find(button => button.querySelector('span')?.textContent === name)
    await vi.waitFor(() => expect(getModelButton('Kimi')).toBeDefined())
    expect(buttons()[0].getAttribute('aria-expanded')).toBe('true')
    expect(invoke).not.toHaveBeenCalledWith('web_preview', expect.anything())
    expect(writeText).not.toHaveBeenCalled()

    vi.mocked(isTauri).mockReturnValue(true)
    getModelButton('Kimi')!.click()
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('web_preview', {
      action: 'fill-draft', session: 'kimi', draft: '请联网搜索并介绍：Claude Code',
    }))
    expect(invoke).toHaveBeenCalledWith('web_preview', expect.objectContaining({
      action: 'resume', session: 'kimi', url: 'https://www.kimi.com/',
    }))
    expect(buttons()[0].getAttribute('aria-expanded')).toBe('false')

    buttons()[1].click()
    await vi.waitFor(() => expect(getModelButton('DeepSeek')).toBeDefined())
    getModelButton('DeepSeek')!.click()
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('web_preview', {
      action: 'fill-draft', session: 'deepseek', draft: '请联网搜索并介绍：Magpie',
    }))
  } finally {
    vi.mocked(isTauri).mockReturnValue(false)
    writeText.mockRestore()
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})
