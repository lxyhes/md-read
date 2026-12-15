// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import { parseMarkdown } from '../parser'
import Outline from './Outline.vue'

it('smoothly scrolls the draft outline on wheel and follows an offscreen caret heading', async () => {
  const draft = parseMarkdown('draft.md', '# First\n\n## Second\n\n###### Deep')
  const state = reactive({ cursor: 0 })
  const app = createApp({ render: () => h(Outline, { editor: true, open: true, label: "草稿", headings: draft.headings, cursor: state.cursor }) })
  const host = document.createElement('div')
  app.mount(host)
  try {
    const panel = host.querySelector('nav')!
    expect(panel.querySelector('.outline-subchapter')).not.toBeNull()
    expect(host.querySelector('.outline-search')).not.toBeNull()
    Object.defineProperties(panel, { clientHeight: { value: 100 }, scrollHeight: { value: 500 } })
    panel.scrollTo = vi.fn()
    panel.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }))
    expect(panel.scrollTo).toHaveBeenCalledWith({ top: 100, behavior: 'smooth' })
    panel.querySelectorAll<HTMLElement>('.outline-row')[1].getBoundingClientRect = () => new DOMRect(0, 200, 80, 30)
    state.cursor = draft.headings[1].sourceLineStart
    await nextTick()
    expect(panel.scrollTo).toHaveBeenLastCalledWith({ top: 130, behavior: 'smooth' })
  } finally {
    app.unmount()
  }
})

it('tracks draft headings and the caret, emits the chosen section, and handles an empty outline', async () => {
  const initial = parseMarkdown('draft.md', '# First\n\nIntro\n\n## Second\n\nText')
  const state = reactive({ document: initial, cursor: 0 })
  const onJump = vi.fn()
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(Outline, { editor: true, open: true, label: "草稿", headings: state.document.headings, cursor: state.cursor, onJump }) })
  app.mount(host)
  try {
    let buttons = host.querySelectorAll<HTMLButtonElement>('.outline-heading-button')
    expect([...buttons].map(button => button.textContent)).toEqual(['First', 'Second'])
    const toggle = host.querySelector<HTMLButtonElement>('.outline-toggle')!
    toggle.click()
    await nextTick()
    expect(host.querySelectorAll('.outline-heading-button')).toHaveLength(1)
    toggle.click()
    await nextTick()
    buttons = host.querySelectorAll<HTMLButtonElement>('.outline-heading-button')
    expect(buttons[0].getAttribute('aria-current')).toBe('location')
    buttons[1].click()
    expect(onJump).toHaveBeenCalledWith(initial.headings[1])
    state.cursor = initial.source.indexOf('## Second')
    await nextTick()
    expect(buttons[1].getAttribute('aria-current')).toBe('location')
    const edited = parseMarkdown('draft.md', '# First\n\nLonger intro\n\n## Second\n\nText')
    state.document = edited
    await nextTick()
    expect(host.querySelectorAll('.outline-heading-button')[1]).toBe(buttons[1])
    buttons[1].click()
    expect(onJump).toHaveBeenLastCalledWith(edited.headings[1])
    state.document = parseMarkdown('draft.md', '# Renamed\n\n## Newly added')
    await nextTick()
    expect(host.textContent).toContain('Renamed')
    expect(host.textContent).toContain('Newly added')
    expect(host.textContent).not.toContain('First')
    state.document = parseMarkdown('draft.md', 'Plain text')
    await nextTick()
    expect(host.querySelector('nav')).toBeNull()
    expect(host.textContent).toContain('这篇文档还没有标题')
  } finally {
    app.unmount()
    host.remove()
  }
})
