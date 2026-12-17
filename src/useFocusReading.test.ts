// @vitest-environment happy-dom
import { effectScope, nextTick, ref } from 'vue'
import { expect, it, vi } from 'vitest'
import { useFocusReading } from './useFocusReading'

it('hides idle tools, wakes on interaction and clears transient cues on exit', async () => {
  vi.useFakeTimers()
  const scope = effectScope()
  const enabled = ref(true)
  const auto = ref(true)
  const heading = ref('序言')
  const ui = scope.run(() => useFocusReading(enabled, auto, heading))!
  try {
    vi.advanceTimersByTime(2999)
    expect(ui.quiet.value).toBe(false)
    ui.wake()
    vi.advanceTimersByTime(3000)
    expect(ui.quiet.value).toBe(true)
    ui.wake()
    expect(ui.quiet.value).toBe(false)
    ui.reading()
    expect(ui.quiet.value).toBe(true)
    heading.value = '下一章'
    await nextTick()
    expect(ui.chapter.value).toBe('下一章')
    vi.advanceTimersByTime(1800)
    expect(ui.chapter.value).toBe('')
    auto.value = false
    await nextTick()
    ui.reading()
    vi.advanceTimersByTime(4000)
    expect(ui.quiet.value).toBe(false)
    heading.value = '末章'
    await nextTick()
    enabled.value = false
    await nextTick()
    expect(ui.chapter.value).toBe('')
  } finally {
    scope.stop()
    vi.useRealTimers()
  }
})
