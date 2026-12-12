import { nextTick, watch, type Ref } from 'vue'

export function useRowSelection(
  list: Ref<HTMLElement | undefined>,
  selected: () => string | null | undefined,
  group: (id: string) => string | undefined,
) {
  // Snapshot the current animation frame so rapid clicks can change direction mid-slide.
  watch(selected, async (id, previous) => {
    const panel = list.value
    if (!panel || !id || !previous || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const from = group(previous) === group(id) ? panel.querySelector('.row-selection')?.getBoundingClientRect() : null
    await nextTick()
    if (panel !== list.value || id !== selected()) return
    const selection = panel.querySelector<HTMLElement>('.row-selection')
    if (!selection) return
    const to = selection.getBoundingClientRect()
    if (!to.height) return

    // A long sweep across unrelated headings makes them look briefly selected.
    const dy = from ? from.top - to.top : 0
    const distance = Math.abs(dy)
    if (!from?.height || distance > Math.min(panel.clientHeight, 180)) {
      selection.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: 'ease-out' })
      return
    }
    selection.animate?.([
      { transform: `translateY(${dy}px) scaleY(${from.height / to.height})` },
      { transform: 'none' },
    ], { duration: Math.min(230, 130 + distance * .7), easing: 'cubic-bezier(.2,.8,.2,1)' })
  })
}
