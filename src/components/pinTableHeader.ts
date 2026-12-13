// Horizontal overflow traps CSS sticky inside the table. Move the original
// header vertically so its column widths and horizontal offset stay native.
export function pinTableHeader(table: HTMLTableElement, viewport: Element) {
  const head = table.tHead
  if (!head || typeof IntersectionObserver === 'undefined') return

  const update = () => {
    const bounds = table.getBoundingClientRect()
    const height = head.getBoundingClientRect().height
    const top = viewport.getBoundingClientRect().top + viewport.clientTop
    const offset = Math.min(top - bounds.top, bounds.height - height)
    // Leave room for at least the same amount of body text on short screens.
    head.style.transform = offset > 0 && height < viewport.clientHeight / 2
      ? `translateY(${offset}px)` : ''
  }

  const resize = new ResizeObserver(update)
  const visibility = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) {
      viewport.addEventListener('scroll', update, { passive: true })
      resize.observe(viewport)
      resize.observe(table)
      resize.observe(head)
      update()
    } else {
      viewport.removeEventListener('scroll', update)
      resize.disconnect()
      head.style.transform = ''
    }
  }, { root: viewport })
  visibility.observe(table)
  return () => {
    visibility.disconnect()
    resize.disconnect()
    viewport.removeEventListener('scroll', update)
    head.style.transform = ''
  }
}
