import { readingPartner } from './readerRegionLayout'
import { onUnmounted, type Ref } from 'vue'

export function useReaderMeasurements(
  viewport: Ref<HTMLElement | null>,
  virtual: Readonly<Ref<boolean>>,
  heights: Ref<Map<string, number>>,
  pairs: Ref<Map<string, string>>,
  invalidate: () => void,
  syncViewport: () => void,
  realign: () => void,
) {
  const mounted = new Set<HTMLElement>()
  let contentObserver: ResizeObserver | undefined
  let blockObserver: ResizeObserver | undefined
  let viewportObserver: ResizeObserver | undefined
  let frame: number | undefined
  let resized = false
  const pending = new Map<HTMLElement, number>()

  // Apply all layout changes in the next frame, after WebKit delivers the whole
  // resize batch. Updating spacer sizes inside the callback starts a resize loop.
  function schedule() {
    frame ??= requestAnimationFrame(() => {
      frame = undefined
      const wasResized = resized
      if (resized) syncViewport()
      resized = false
      let next: Map<string, number> | undefined
      // Offscreen rows won't receive a resize event when the pane stacks.
      const stack = wasResized && pairs.value.size ? viewport.value?.querySelector('.virtual-regions') : null
      const stacked = stack && !getComputedStyle(stack).getPropertyValue('--reading-wide')
      let nextPairs: Map<string, string> | undefined = stacked ? new Map() : undefined
      for (const [region, height] of pending) {
        const id = region.dataset.regionId
        if (!id || !mounted.has(region) || !region.isConnected || height <= 0) continue
        const partner = stacked ? undefined : readingPartner(region)
        if (pairs.value.get(id) !== partner) {
          nextPairs ??= new Map(pairs.value)
          if (partner) nextPairs.set(id, partner)
          else nextPairs.delete(id)
        }
        if (Math.abs((heights.value.get(id) ?? 0) - height) < .5) continue
        next ??= new Map(heights.value)
        next.set(id, height)
      }
      pending.clear()
      if (nextPairs) pairs.value = nextPairs
      if (next) heights.value = next
      invalidate()
      if (wasResized || next || nextPairs) realign()
    })
  }

  function disconnect() {
    contentObserver?.disconnect()
    viewportObserver?.disconnect()
    blockObserver?.disconnect()
    blockObserver = undefined
    mounted.clear()
    pending.clear()
    if (frame !== undefined) cancelAnimationFrame(frame)
    frame = undefined
    resized = false
  }
  onUnmounted(disconnect)

  function observeRenderedRegionSizes() {
    if (!blockObserver) return
    const current = new Set(virtual.value
      ? viewport.value?.querySelectorAll<HTMLElement>('.reader-markdown [data-region-id]') : undefined)
    for (const block of mounted) {
      if (current.has(block)) continue
      blockObserver.unobserve(block)
      mounted.delete(block)
    }
    for (const block of current) {
      if (mounted.has(block)) continue
      mounted.add(block)
      blockObserver.observe(block)
    }
  }

  function observeReaderLayout() {
    disconnect()
    invalidate()
    const content = viewport.value?.querySelector<HTMLElement>('.reader-content')
    if (!content || !viewport.value || typeof ResizeObserver === 'undefined') return
    contentObserver = new ResizeObserver(() => { resized = true; schedule() })
    contentObserver.observe(content)
    blockObserver = new ResizeObserver(entries => {
      for (const entry of entries) {
        const region = entry.target as HTMLElement
        if (!mounted.has(region)) continue
        const style = getComputedStyle(region)
        const size = entry.borderBoxSize?.[0]?.blockSize ?? region.offsetHeight
        pending.set(region, size + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0))
      }
      schedule()
    })
    viewportObserver = new ResizeObserver(() => { resized = true; schedule() })
    viewportObserver.observe(viewport.value)
    observeRenderedRegionSizes()
  }

  return { observeReaderLayout, observeRenderedRegionSizes }
}
