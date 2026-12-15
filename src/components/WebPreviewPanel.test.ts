// @vitest-environment happy-dom
import { createApp, h, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import WebPreviewPanel from './WebPreviewPanel.vue'

const invoke = vi.hoisted(() => vi.fn())
vi.mock('@tauri-apps/api/core', () => ({ invoke, isTauri: () => true }))
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => {} }))

it.each(['open', 'resume', 'reload'])('retains the webview after failed %s and allows retry', async failing => {
  const actions: string[] = []
  let fail = false
  invoke.mockImplementation(async (_, { action }) => {
    actions.push(action)
    if (fail && action === failing) throw new Error('temporary failure')
  })
  const active = ref(true)
  const url = ref('https://example.com/')
  const host = document.createElement('div')
  const app = createApp(() => h(WebPreviewPanel, { active: active.value, url: url.value, session: 'web-1' }))
  app.mount(host)
  const reload = () => host.querySelector<HTMLButtonElement>('[aria-label="重新加载网页"]')!.click()
  try {
    await vi.waitFor(() => expect(actions).toContain('open'))
    fail = true
    if (failing === 'resume') {
      active.value = false
      await vi.waitFor(() => expect(actions).toContain('park'))
      active.value = true
    } else if (failing === 'open') url.value += 'next'
    else reload()
    await vi.waitFor(() => expect(host.textContent).toContain('temporary failure'))
    expect(actions).not.toContain('close')
    fail = false
    if (failing === 'resume') {
      active.value = false
      const count = actions.length
      await vi.waitFor(() => expect(actions.slice(count)).toContain('park'))
      active.value = true
      await vi.waitFor(() => expect(host.textContent).not.toContain('temporary failure'))
      return
    }
    const before = actions.length
    reload()
    await vi.waitFor(() => expect(actions.slice(before)).toContain(failing))
  } finally {
    app.unmount()
    await vi.waitFor(() => expect(actions.at(-1)).toBe('close'))
  }
})
