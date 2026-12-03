// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { createApp, h } from 'vue'
import { parseMarkdown } from '../parser'
import ViewerCode from './ViewerCode.vue'

it('switches JSON display, line count, and copying between formatted and original text', async () => {
  const source = '{"id":9007199254740993}'
  const formatted = '{\n  "id": 9007199254740993\n}'
  const region = parseMarkdown('json.md', `\`\`\`json\n${source}\n\`\`\``).regions[0]
  const host = document.createElement('div')
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  const app = createApp({ render: () => h(ViewerCode, { region }) })
  app.mount(host)
  const click = (label: string) => [...host.querySelectorAll('button')].find(button => button.textContent === label)!.click()
  const displayedCode = () => host.querySelector('pre code')?.textContent
  try {
    click('格式化显示')
    await vi.waitFor(() => expect(displayedCode()).toBe(formatted))
    expect(host.querySelector('.code-language small')?.textContent).toBe('3 行')
    click('复制全部')
    expect(writeText).toHaveBeenCalledWith(formatted)
    click('查看原文')
    await vi.waitFor(() => expect(displayedCode()).toBe(source))
    expect(region.textContent).toBe(source)
  } finally {
    app.unmount()
    writeText.mockRestore()
  }
})
