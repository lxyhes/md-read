// @vitest-environment happy-dom
import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { createApp } from 'vue'
import App from './App.vue'
import { useReaderStore } from './stores/reader'

vi.mock('./startup', () => ({ startupStylesReady: Promise.resolve() }))

it('shows the first 18 matching regions in document order with their match counts', async () => {
  const pinia = createPinia()
  const store = useReaderStore(pinia)
  vi.spyOn(store, 'bootstrap').mockResolvedValue()
  const paragraphs = Array.from({ length: 20 }, (_, index) => `第 ${index + 1} 段。猫和猫。`)
  await store.addOpenedFiles([
    { path: 'first.md', source: paragraphs.slice(0, 10).join('\n\n') },
    { path: 'second.md', source: paragraphs.slice(10).join('\n\n') },
  ], { persist: false })

  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(App).use(pinia)
  app.mount(host)
  try {
    const search = await vi.waitFor(() => {
      const button = host.querySelector<HTMLButtonElement>('button[aria-label="搜索文档"]')
      expect(button).not.toBeNull()
      return button!
    })
    search.click()
    const input = await vi.waitFor(() => {
      const field = host.querySelector<HTMLInputElement>('input[aria-label="搜索内容"]')
      expect(field).not.toBeNull()
      return field!
    })
    input.value = '猫'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.waitFor(() => {
      const results = host.querySelectorAll('.global-search-dialog .search-results button small')
      expect(Array.from(results, row => row.textContent)).toEqual(paragraphs.slice(0, 18).map(text => `${text} · 2 处匹配`))
    })
    expect(host.querySelector('.search-count')?.textContent).toBe('36 个匹配')
  } finally {
    app.unmount()
    host.remove()
    localStorage.clear()
  }
})
