// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import SlidingTabs from './SlidingTabs.vue'

it.each([
  { vertical: false, key: 'ArrowLeft' },
  { vertical: true, key: 'ArrowUp' },
])('keeps applied state separate and skips disabled tabs with $key', async ({ vertical, key }) => {
  const host = document.createElement('div')
  document.body.append(host)
  const selected = ref('first')
  const app = createApp(() => h(SlidingTabs, {
    label: '分类',
    vertical,
    selected: selected.value,
    applied: 'first',
    items: [
      { label: '第一项', value: 'first' },
      { label: '加载中', value: 'loading', disabled: true },
      { label: '最后一项', value: 'last' },
    ],
    onSelect: (value: string) => { selected.value = value },
  }))
  app.mount(host)
  try {
    const [first, , last] = host.querySelectorAll('button')
    last.click()
    await nextTick()
    expect(last.getAttribute('aria-selected')).toBe('true')
    expect(first.getAttribute('aria-current')).toBe('true')
    last.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    await nextTick()
    expect(selected.value).toBe('first')
    expect(document.activeElement).toBe(first)
    expect(first.tabIndex).toBe(0)
    expect(last.tabIndex).toBe(-1)
  } finally {
    app.unmount()
    host.remove()
  }
})
