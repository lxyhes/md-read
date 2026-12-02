// @vitest-environment happy-dom
import { createApp, nextTick } from 'vue'
import { expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { activeAppDialog, resolveAppDialog } from '../appDialog'
import StorageSettings from './StorageSettings.vue'

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: vi.fn() }))
vi.mock('../persistence', () => ({
  inspectDatabaseStorage: async () => ({ indexCount: 1, indexBytes: 1024, databaseBytes: 4096, freeBytes: 0 }),
  compactDatabase: vi.fn(),
}))

it('clears only the confirmed AI service and leaves active sessions unavailable', async () => {
  let deepseekBytes = 2048
  vi.mocked(invoke).mockImplementation(async (_, args) => {
    if (!args || !('session' in args)) throw new Error('缺少会话')
    if (args.session === 'deepseek') {
      if ('clear' in args && args.clear) deepseekBytes = 0
      return { bytes: deepseekBytes, inUse: false }
    }
    if (args.session === 'kimi') return { bytes: 1024, inUse: true }
    return { bytes: 0, inUse: false }
  })
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(StorageSettings, { clearIndex: vi.fn() })
  const row = (name: string) => [...host.querySelectorAll('.storage-row')].find(element => element.querySelector('strong')?.textContent === name)
  const clearCalls = () => vi.mocked(invoke).mock.calls.filter(([, args]) => args && 'clear' in args && args.clear)
  app.mount(host)
  try {
    await vi.waitFor(() => expect(row('DeepSeek')).toBeDefined())
    expect(row('Kimi')?.querySelector('button')?.disabled).toBe(true)
    row('DeepSeek')?.querySelector('button')?.click()
    expect(activeAppDialog.value?.title).toContain('DeepSeek')
    await nextTick()
    resolveAppDialog(false)
    await vi.waitFor(() => expect(row('DeepSeek')?.querySelector('button')?.disabled).toBe(false))
    expect(clearCalls()).toEqual([])

    row('DeepSeek')?.querySelector('button')?.click()
    expect(activeAppDialog.value?.title).toContain('DeepSeek')
    resolveAppDialog(true)
    await vi.waitFor(() => expect(row('DeepSeek')).toBeUndefined())
    expect(clearCalls()).toEqual([
      ['ai_web_storage', { session: 'deepseek', clear: true }],
    ])
    expect(row('Kimi')).toBeDefined()
  } finally {
    if (activeAppDialog.value) resolveAppDialog(false)
    app.unmount()
    host.remove()
  }
})
