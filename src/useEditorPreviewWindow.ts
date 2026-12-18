import { computed, nextTick, ref, shallowRef, watch, type Ref } from 'vue'
import { buildRegionLayout, findVirtualIndex, includeImagePartners, readingPartner, virtualRegionThreshold } from './readerRegionLayout'
import type { ReaderRegion } from './types'

export function useEditorPreviewWindow(viewport: Ref<HTMLElement | undefined>, regions: Readonly<Ref<readonly ReaderRegion[]>>) {
  const virtual = computed(() => regions.value.length > virtualRegionThreshold)
  const pairs = shallowRef(new Map<string, string>())
  const measured = shallowRef(new Map<string, number>())
  const top = ref(0)
  const height = ref(0)
  const padding = ref(0)
  const layout = computed(() => buildRegionLayout(regions.value, measured.value, 0, pairs.value))
  const range = computed(() => {
    if (!virtual.value) return { start: 0, end: regions.value.length, before: 0, after: 0, regions: regions.value }
    const current = layout.value
    const screen = height.value || 720
    const offset = Math.max(0, top.value - padding.value)
    const overscan = screen * 2
    const { start, end } = includeImagePartners(regions.value,
      findVirtualIndex(current, offset - overscan),
      Math.min(regions.value.length, findVirtualIndex(current, offset + screen + overscan) + 2))
    const endOffset = current.offsets[end] ?? current.total
    return { start, end, before: current.offsets[start], after: current.total - endOffset, regions: regions.value.slice(start, end) }
  })

  watch(regions, (current) => {
    if (!measured.value.size) return
    const next = new Map<string, number>()
    for (const { id } of current) {
      const size = measured.value.get(id)
      if (size !== undefined) next.set(id, size)
    }
    if (next.size !== measured.value.size) measured.value = next
  })

  function syncScroll() {
    if (viewport.value) top.value = viewport.value.scrollTop
  }

  watch(viewport, (element, _, onCleanup) => {
    if (!element) return
    let width = element.clientWidth
    const syncViewport = () => {
      const nextWidth = element.clientWidth
      if (width !== nextWidth) {
        width = nextWidth
        pairs.value = new Map()
        measured.value = new Map()
      }
      height.value = element.clientHeight
      padding.value = parseFloat(getComputedStyle(element.firstElementChild ?? element).paddingTop) || 0
      syncScroll()
    }
    syncViewport()
    if (typeof ResizeObserver === 'undefined') return

    const observed = new Set<HTMLElement>()
    const observer = new ResizeObserver((entries) => {
      let nextPairs: Map<string, string> | undefined
      let next: Map<string, number> | undefined
      for (const entry of entries) {
        const block = entry.target as HTMLElement
        const id = block.dataset.editorRegionId
        const size = entry.borderBoxSize?.[0]?.blockSize ?? block.offsetHeight
        if (!id || !observed.has(block) || size <= 0) continue
        const partner = readingPartner(block)
        if (pairs.value.get(id) !== partner) {
          nextPairs ??= new Map(pairs.value)
          if (partner) nextPairs.set(id, partner)
          else nextPairs.delete(id)
        }
        if (Math.abs(size - (measured.value.get(id) ?? 0)) < .5) continue
        next ??= new Map(measured.value)
        next.set(id, size)
      }
      if (nextPairs) pairs.value = nextPairs
      if (next) measured.value = next
    })
    const viewportObserver = new ResizeObserver(syncViewport)
    viewportObserver.observe(element)
    const stop = watch([virtual, regions, () => range.value.start, () => range.value.end], () => {
      const mounted = new Set(virtual.value ? element.querySelectorAll<HTMLElement>('[data-editor-region-id]') : undefined)
      for (const block of observed) {
        if (mounted.has(block)) continue
        observer.unobserve(block)
        observed.delete(block)
      }
      for (const block of mounted) {
        if (observed.has(block)) continue
        observer.observe(block)
        observed.add(block)
      }
    }, { immediate: true, flush: 'post' })
    onCleanup(() => {
      stop()
      pairs.value = new Map()
      observer.disconnect()
      viewportObserver.disconnect()
      measured.value = new Map()
    })
  }, { flush: 'post' })

  async function scrollToRegion(id: string, fragment?: string) {
    await nextTick()
    const element = viewport.value
    if (!element) return
    const selector = `[data-editor-region-id="${id}"]`
    if (virtual.value && !element.querySelector(selector)) {
      const index = regions.value.findIndex(region => region.id === id)
      if (index < 0) return
      element.scrollTo({ top: layout.value.offsets[index] + padding.value, behavior: 'instant' })
      syncScroll()
      await nextTick()
      if (viewport.value !== element) return
    }
    const region = element.querySelector(selector)
    const target = fragment ? region?.querySelector(`#${CSS.escape(fragment)}`) ?? region : region
    if (!target) return
    const position = element.scrollTop + target.getBoundingClientRect().top - element.getBoundingClientRect().top
    element.scrollTo({ top: position, behavior: 'instant' })
    syncScroll()
  }

  return { virtual, range, syncScroll, scrollToRegion }
}
