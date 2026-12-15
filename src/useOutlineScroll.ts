import { ref } from 'vue'

export function useOutlineScroll() {
  const list = ref<HTMLElement>()
  const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  let wheelTarget = 0
  let wheelAt = -Infinity

  function scrollOutline(event: WheelEvent) {
    const panel = list.value
    const delta = event.deltaY
    // Keep high-resolution trackpad gestures and browser zoom native.
    const coarse = event.deltaMode !== 0 || (Number.isInteger(delta) && Math.abs(delta) >= 80)
    if (!panel || !coarse || !event.cancelable || event.ctrlKey || event.metaKey || event.shiftKey ||
        Math.abs(delta) <= Math.abs(event.deltaX) || reduceMotion()) {
      wheelAt = -Infinity
      return
    }
    const max = panel.scrollHeight - panel.clientHeight
    if (max <= 0) return
    const unit = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? panel.clientHeight : 1
    const now = performance.now()
    const continuing = now - wheelAt < 180 && (wheelTarget - panel.scrollTop) * delta > 0
    const start = continuing ? wheelTarget : panel.scrollTop
    wheelTarget = Math.max(0, Math.min(max, start + delta * unit))
    wheelAt = now
    event.preventDefault()
    panel.scrollTo({ top: wheelTarget, behavior: 'smooth' })
  }

  // Only move the outline. Scrolling an ancestor here can disturb the reading position.
  function revealRow(row: HTMLElement | null | undefined, center = false) {
    const panel = list.value
    if (!panel || !row || panel.scrollHeight <= panel.clientHeight) return
    const bounds = panel.getBoundingClientRect()
    const rect = row.getBoundingClientRect()
    const top = rect.top - bounds.top - panel.clientTop
    const bottom = top + rect.height
    if (!center && top >= 0 && bottom <= panel.clientHeight) return
    const offset = center ? (top + bottom - panel.clientHeight) / 2
      : top < 0 ? top : bottom - panel.clientHeight
    wheelAt = -Infinity
    panel.scrollTo({
      top: panel.scrollTop + offset,
      behavior: reduceMotion() ? 'instant' : 'smooth',
    })
  }

  return { list, scrollOutline, revealRow }
}
