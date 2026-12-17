// A DOM Range can cross emphasis and link boundaries without changing the
// underlying Markdown, annotations, or text selection.
export function citationRange(root: HTMLElement, excerpt: string): Range | undefined {
  const needle = excerpt.replace(/^…|…$/g, '').replace(/\s+/g, ' ').trim()
  if (!needle) return
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: { node: Node; start: number }[] = []
  let text = ''
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest('button, [aria-hidden="true"]')) continue
    nodes.push({ node, start: text.length })
    text += node.textContent
  }
  const pattern = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll(' ', '\\s+')
  const match = new RegExp(pattern).exec(text)
  if (!match) return
  const end = match.index + match[0].length
  const first = nodes.find(item => item.start + (item.node.textContent?.length ?? 0) > match.index)
  const last = nodes.find(item => item.start + (item.node.textContent?.length ?? 0) >= end)
  if (!first || !last) return
  const range = document.createRange()
  range.setStart(first.node, match.index - first.start)
  range.setEnd(last.node, end - last.start)
  return range
}
