export const maxHighlightedCodeCharacters = 24 * 1024

export function isLongCodeBlock(source: string) {
  if (!canHighlightCode(source)) return true
  let breakPosition = -1
  for (let line = 1; line < 100; line++) {
    breakPosition = source.indexOf('\n', breakPosition + 1)
    if (breakPosition < 0) return false
  }
  return true
}

export function canHighlightCode(source: string) {
  if (source.length > maxHighlightedCodeCharacters) return false
  let previousBreak = -1
  for (let line = 1; line <= 500; line++) {
    const nextBreak = source.indexOf('\n', previousBreak + 1)
    const end = nextBreak < 0 ? source.length : nextBreak
    if (end - previousBreak - 1 > 1500) return false
    if (nextBreak < 0) return true
    previousBreak = nextBreak
  }
  return false
}

export function plainCodeHtml(source: string) {
  const escaped = source.replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char] ?? char)
  return `<pre><code>${escaped}</code></pre>`
}

export function codeLineAtPoint(event: MouseEvent) {
  if (!(event.target instanceof Element)) return ''
  const line = event.target.closest('.line')
  if (line) return line.textContent?.trimEnd() ?? ''
  const code = event.target.closest('pre > code')
  if (!code) return ''
  const caret = code.ownerDocument.caretRangeFromPoint?.(event.clientX, event.clientY)
  if (!caret || caret.startContainer.nodeType !== Node.TEXT_NODE || caret.startContainer.parentNode !== code) return ''
  const text = caret.startContainer.textContent ?? ''
  const offset = caret.startOffset
  const start = offset ? text.lastIndexOf('\n', offset - 1) + 1 : 0
  const end = text.indexOf('\n', offset)
  return text.slice(start, end < 0 ? text.length : end).trimEnd()
}
