import { afterEach, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import { parseMarkdown, parseMarkdownAsync } from '../parser'
import { useMarkdownPreview } from '../useMarkdownPreview'
import { markdownProcessor } from './processor'
import { workerThreshold } from './parseWorker'

const requests: TestWorker[] = []
class TestWorker {
  source = ''
  onmessage!: (event: { data: { tree: unknown } }) => void
  onerror!: () => void
  terminate = vi.fn()
  postMessage(text: string) { this.source = text; requests.push(this) }
  finish() { this.onmessage({ data: { tree: structuredClone(markdownProcessor.parse(this.source)) } }) }
}
const source = '# 内容\r\n\r\n![[示例.png]]\r\n\r\n' + 'x'.repeat(workerThreshold)

afterEach(() => { requests.length = 0; vi.unstubAllGlobals() })

it('keeps headings, original offsets, and asset resolution identical across the worker boundary', async () => {
  vi.stubGlobal('Worker', TestWorker)
  const resolve = (value: string) => 'blob:' + value
  const result = parseMarkdownAsync('doc.md', source, resolve)
  expect(requests[0].source).not.toContain('\r')
  requests[0].finish()
  const expected = parseMarkdown('doc.md', source, resolve)
  expect(await result).toEqual({ ...expected, updatedAt: expect.any(Number) })
  expect(requests[0].terminate).toHaveBeenCalledOnce()
})

it('keeps documents readable when a WebView rejects the worker', async () => {
  vi.stubGlobal('Worker', TestWorker)
  const result = parseMarkdownAsync('doc.md', source)
  requests[0].onerror()
  expect((await result).headings[0].text).toBe('内容')
  expect(requests[0].terminate).toHaveBeenCalledOnce()
})

it('cancels superseded previews and releases workers on editor disposal', async () => {
  vi.stubGlobal('Worker', TestWorker)
  const scope = effectScope()
  const text = ref(source)
  const preview = scope.run(() => useMarkdownPreview(() => ({
    path: 'doc.md', source: text.value, renderHtml: true, resolveUrl: url => url,
  })))!
  text.value = '# New'
  expect(requests[0].terminate).toHaveBeenCalledOnce()
  requests[0].finish()
  await Promise.resolve()
  expect(preview.value.document?.title).toBe('New')
  text.value = source
  scope.stop()
  expect(requests[1].terminate).toHaveBeenCalledOnce()
})
