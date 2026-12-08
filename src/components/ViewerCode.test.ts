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

it('copies the clicked line from a large plain code block', async () => {
  const source = ['first', 'copy this line', ...Array.from({ length: 550 }, () => 'rest')].join('\n')
  const region = parseMarkdown('long-code.md', '\x60\x60\x60bash\n' + source + '\n\x60\x60\x60').regions[0]
  const host = document.createElement('div')
  const app = createApp({ render: () => h(ViewerCode, { region }) })
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  const previousCaret = Object.getOwnPropertyDescriptor(document, 'caretRangeFromPoint')
  app.mount(host)
  try {
    const button = (label: string) => [...host.querySelectorAll('button')].find(item => item.textContent?.trim() === label)!
    button('折叠代码').click()
    await vi.waitFor(() => expect(host.querySelector('pre code')).toBeNull())
    expect(button('复制全部').disabled).toBe(false)
    button('展开代码').click()
    await vi.waitFor(() => expect(host.querySelector('pre code')?.textContent).toBe(source))
    const code = host.querySelector('pre code')!
    const caret = document.createRange()
    caret.setStart(code.firstChild!, 8)
    caret.collapse(true)
    Object.defineProperty(document, 'caretRangeFromPoint', { configurable: true, value: () => caret })
    code.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    const copyLine = [...host.querySelectorAll('button')].find(button => button.textContent === '复制当前行')!
    await vi.waitFor(() => expect(copyLine.disabled).toBe(false))
    copyLine.click()
    expect(writeText).toHaveBeenCalledWith('copy this line')
  } finally {
    app.unmount()
    writeText.mockRestore()
    if (previousCaret) Object.defineProperty(document, 'caretRangeFromPoint', previousCaret)
    else Reflect.deleteProperty(document, 'caretRangeFromPoint')
  }
})
