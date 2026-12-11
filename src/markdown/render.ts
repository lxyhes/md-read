import DOMPurify from 'dompurify'
import {
  createRenderContext,
  escapeHtml,
  isQuarkImageUrl,
  nodeText,
  renderMath,
  safeImageUrl,
  safeMediaUrl,
  safeUrl,
  type MarkdownUrlResolver,
  type MdastNode,
  type RenderContext,
} from './shared'

function sanitizeRawHtml(value: string, resolveUrl: MarkdownUrlResolver) {
  if (/^<br\s*\/?>$/i.test(value)) return '<br />'
  if (typeof window === 'undefined') return escapeHtml(value)
  if (/^<img\s[^<>]*>\s*$/i.test(value)) {
    const image = new DOMParser().parseFromString(value, 'text/html').querySelector('img')
    const url = resolveUrl(image?.getAttribute('src') ?? '')
    const width = image?.getAttribute('width') ?? ''
    const height = image?.getAttribute('height') ?? ''
    const title = image?.getAttribute('title')
    return `<img src="${safeImageUrl(url)}" alt="${escapeHtml(image?.alt ?? '')}"${/^\d+%?$/.test(width) ? ` width="${width}"` : ''}${/^\d+%?$/.test(height) ? ` height="${height}"` : ''}${title ? ` title="${escapeHtml(title)}"` : ''}${imageReferrerPolicyAttribute(url)}>`
  }
  const sanitized = DOMPurify.sanitize(value, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select', 'option'],
    FORBID_ATTR: ['target', 'style', 'srcset'],
  })
  const template = document.createElement('template')
  template.innerHTML = sanitized
  template.content.querySelectorAll('[style], [srcset]').forEach((element) => {
    element.removeAttribute('style')
    element.removeAttribute('srcset')
  })
  template.content.querySelectorAll('img[src]').forEach((image) => {
    const url = resolveUrl(image.getAttribute('src') ?? '')
    if (safeImageUrl(url)) image.setAttribute('src', url)
    else image.removeAttribute('src')
    if (imageReferrerPolicyAttribute(url)) image.setAttribute('referrerpolicy', 'no-referrer')
  })
  return template.innerHTML
}

function autoLinkEnabled() {
  if (typeof localStorage === 'undefined') return true
  try { return JSON.parse(localStorage.getItem('moyue:advanced-settings') ?? '{}').autoLink !== false }
  catch { return true }
}

function imageReferrerPolicyAttribute(url: string) {
  if (isQuarkImageUrl(url)) return ' referrerpolicy="no-referrer"'
  if (typeof localStorage === 'undefined') return ''
  try { return JSON.parse(localStorage.getItem('moyue:advanced-settings') ?? '{}').remoteImagePrivacy === true ? ' referrerpolicy="no-referrer"' : '' }
  catch { return '' }
}

function extendedTextHtml(value: string) {
  return escapeHtml(value)
    .replace(/(^|\r?\n)\u3000+/g, (match) => match.replace(/\u3000/g, '&nbsp;'))
    .replace(/==([^=\n]+)==/g, '<mark>$1</mark>')
    .replace(/(^|[^~])~([^~\n]+)~(?!~)/g, '$1<sub>$2</sub>')
    .replace(/\^([^\^\n]+)\^/g, '<sup>$1</sup>')
}

function inlineHtml(node: MdastNode, preserveSoftBreaks = false, resolveUrl: MarkdownUrlResolver = (url) => url, context = createRenderContext()): string {
  const children = () => (node.children ?? []).map((child) => inlineHtml(child, preserveSoftBreaks, resolveUrl, context)).join('')
  switch (node.type) {
    case 'text': return extendedTextHtml(node.value ?? '').replace(preserveSoftBreaks ? /\r?\n/g : /$^/g, '<br />')
    case 'emphasis': return `<em>${children()}</em>`
    case 'strong': return `<strong>${children()}</strong>`
    case 'wechatSearchTerm': {
      const term = escapeHtml(node.value ?? '')
      return `<button type="button" class="wechat-search-term" aria-label="选择 AI 搜索 ${term}">${term}</button>`
    }
    case 'stepLabel': return `<strong class="step-label">${children()}</strong>`
    case 'delete': return `<del>${children()}</del>`
    case 'inlineCode': return `<code>${escapeHtml(node.value ?? '')}</code>`
    case 'link': return !autoLinkEnabled() && nodeText(node) === node.url ? escapeHtml(nodeText(node)) : `<a href="${safeUrl(resolveUrl(node.url ?? ''))}" target="_blank" rel="noreferrer">${children()}</a>`
    case 'image': {
      const url = resolveUrl(node.url ?? '')
      return `<img src="${safeImageUrl(url)}" alt="${escapeHtml(node.title ?? nodeText(node))}" loading="lazy" decoding="async"${imageReferrerPolicyAttribute(url)} />`
    }
    case 'break': return '<br />'
    case 'inlineMath': return renderMath(node.value ?? '', false)
    case 'footnoteReference': {
      const identifier = node.identifier ?? node.label ?? ''
      const existing = context.footnoteOrder.indexOf(identifier)
      const index = existing >= 0 ? existing : context.footnoteOrder.push(identifier) - 1
      const occurrence = (context.footnoteReferences.get(identifier) ?? 0) + 1
      context.footnoteReferences.set(identifier, occurrence)
      return `<sup class="footnote-ref"><a href="#footnote-${index + 1}" id="footnote-ref-${index + 1}${occurrence > 1 ? `-${occurrence}` : ''}">[${index + 1}]</a></sup>`
    }
    case 'html': return sanitizeRawHtml(node.value ?? '', resolveUrl)
    default: return children()
  }
}

function tocHtml(context: RenderContext) {
  if (!context.headings.length) return '<nav class="markdown-toc"><p>当前文档还没有标题。</p></nav>'
  return `<nav class="markdown-toc" aria-label="文档目录"><strong>目录</strong><ol>${context.headings.map((heading) => `<li class="toc-depth-${heading.depth}"><a href="#${heading.id}">${escapeHtml(heading.text)}</a></li>`).join('')}</ol></nav>`
}

const calloutTitles: Record<string, string> = {
  note: 'Note', tip: 'Tip', important: 'Important', warning: 'Warning', caution: 'Caution', info: 'Info',
  success: 'Success', failure: 'Failure', danger: 'Danger', bug: 'Bug', example: 'Example', quote: 'Quote',
}

function calloutMarker(node: MdastNode) {
  if (node.type !== 'blockquote' || node.children?.[0]?.type !== 'paragraph') return null
  const text = nodeText(node.children[0])
  const firstLineEnd = text.search(/\r?\n/)
  const firstLine = firstLineEnd < 0 ? text : text.slice(0, firstLineEnd)
  const match = firstLine.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION|INFO|SUCCESS|FAILURE|DANGER|BUG|EXAMPLE|QUOTE)\](?:[ \t]+(.+))?$/i)
  if (!match) return null
  return { kind: match[1].toLowerCase(), title: match[2]?.trim() || calloutTitles[match[1].toLowerCase()], markerLength: firstLineEnd < 0 ? firstLine.length : firstLineEnd + (text[firstLineEnd] === '\r' ? 2 : 1) }
}

function withoutCalloutMarker(node: MdastNode, markerLength: number): MdastNode {
  let remaining = markerLength
  const children = (node.children ?? []).flatMap((child) => {
    if (remaining <= 0) return [child]
    const text = nodeText(child)
    if (!text) return [child]
    if (remaining >= text.length) { remaining -= text.length; return [] }
    if (child.type === 'text') return [{ ...child, value: text.slice(remaining) }]
    return [child]
  })
  return { ...node, children }
}

function calloutHtml(node: MdastNode, resolveUrl: MarkdownUrlResolver, context: RenderContext, source?: string): string | null {
  const marker = calloutMarker(node)
  if (!marker) return null
  const first = node.children?.[0]
  const bodyNodes = first ? [withoutCalloutMarker(first, marker.markerLength), ...(node.children ?? []).slice(1)] : (node.children ?? [])
  const bodyHtml = bodyNodes
    .filter((child) => child.type !== 'paragraph' || (child.children ?? []).length > 0)
    .map((child) => blockHtml(child, resolveUrl, context, source))
    .join('')
  return `<aside class="markdown-callout callout-${marker.kind}"><div class="callout-title">${escapeHtml(marker.title)}</div><div class="callout-body">${bodyHtml}</div></aside>`
}

function numberedHeading(value: string) {
  const normalized = value.trim().replace(/^\*{4}(?=\s*\d)\s*/, '')
  const match = normalized.match(/^(\d+(?:\.\d+)*)(?:[ \t]+|(?=[A-Za-z]))(.+)$/)
  return match?.[2].trim() ? { number: match[1], title: match[2].trim() } : null
}

function standaloneImageNode(node: MdastNode): MdastNode | null {
  if (node.type === 'image') return node
  if (node.type === 'paragraph' && node.children?.length === 1 && node.children[0]?.type === 'image') return node.children[0]
  return null
}

function standaloneVideoNode(node: MdastNode): MdastNode | null {
  if (node.type !== 'paragraph' || node.children?.length !== 1) return null
  const link = node.children[0]
  if (link?.type !== 'link') return null
  const label = nodeText(link).trim().toLowerCase()
  return label === '视频' || label === 'video' || /\.(?:mp4|webm|mov|m4v|ogv|ogg)(?:[?#].*)?$/i.test(link.url ?? '') ? link : null
}

function videoOptions(title: string | null | undefined) {
  const options = { poster: '', track: '', lang: 'zh-CN', label: '字幕' }
  for (const item of (title ?? '').split(';')) {
    const [key, ...rest] = item.split('=')
    const value = rest.join('=').trim()
    if (!value) continue
    if (key.trim().toLowerCase() === 'poster') options.poster = value
    if (key.trim().toLowerCase() === 'track') options.track = value
    if (key.trim().toLowerCase() === 'lang') options.lang = value
    if (key.trim().toLowerCase() === 'label') options.label = value
  }
  return options
}

export function renderVideoNode(video: MdastNode, resolveUrl: MarkdownUrlResolver = (url) => url, fallbackCaption = '视频'): string {
  const options = videoOptions(video.title)
  const poster = options.poster ? ` poster="${safeImageUrl(resolveUrl(options.poster))}"` : ''
  const track = options.track ? `<track src="${safeMediaUrl(resolveUrl(options.track))}" kind="subtitles" srclang="${escapeHtml(options.lang)}" label="${escapeHtml(options.label)}" default />` : ''
  const caption = options.poster || options.track ? fallbackCaption : video.title || nodeText(video) || fallbackCaption
  return `<figure class="markdown-video"><video src="${safeMediaUrl(resolveUrl(video.url ?? ''))}"${poster} controls preload="metadata">${track}</video><figcaption>${escapeHtml(caption)}</figcaption></figure>`
}

function blockHtml(node: MdastNode, resolveUrl: MarkdownUrlResolver = (url) => url, context = createRenderContext(), source?: string, inList = false, leadingBlankLines = 0): string {
  const children = () => (node.children ?? []).map((child) => blockHtml(child, resolveUrl, context, source, inList || node.type === 'listItem')).join('')
  const inlineChildren = (preserveSoftBreaks = false) => (node.children ?? []).map((child) => inlineHtml(child, preserveSoftBreaks, resolveUrl, context)).join('')
  switch (node.type) {
    case 'heading': {
      const depth = node.depth ?? 1
      const heading = context.headings[context.headingIndex++]
      const id = heading?.id ? ` id="${heading.id}"` : ''
      const number = numberedHeading(nodeText(node))
      const plainTextHeading = (node.children ?? []).every((child) => child.type === 'text')
      if (!number || !plainTextHeading) return `<h${depth}${id}>${inlineChildren()}</h${depth}>`
      return `<h${depth}${id} class="numbered-heading"><span class="heading-number">${escapeHtml(number.number)}</span><span class="heading-text">${escapeHtml(number.title)}</span></h${depth}>`
    }
    case 'paragraph': {
      if (nodeText(node).trim().toLowerCase() === '[toc]') return tocHtml(context)
      const standaloneImage = standaloneImageNode(node)
      if (standaloneImage) return blockHtml(standaloneImage, resolveUrl, context)
      const video = standaloneVideoNode(node)
      if (video) return renderVideoNode(video, resolveUrl)
      const content = inlineChildren(true)
      if (inList) return `<p>${content.replace(/^(?:\s|&nbsp;|\u00a0|\u3000)+/, '')}</p>`
      return source ? sourceIndentedHtml(`<p>${content}</p>`, source, node) : `<p>${content}</p>`
    }
    case 'blockquote': {
      const [marker, list] = node.children ?? []
      if (node.children?.length === 2 && marker?.type === 'paragraph' && nodeText(marker).trim() === '[!STEPS]' && list?.type === 'list' && list.ordered) {
        const items = (list.children ?? []).map((item) => {
          const [paragraph, ...otherBlocks] = item.children ?? []
          const [label, ...body] = paragraph?.children ?? []
          if (paragraph?.type !== 'paragraph' || label?.type !== 'strong') return item
          const firstBlock = { ...paragraph, children: [{ ...label, type: 'stepLabel' }, ...body] }
          return { ...item, children: [firstBlock, ...otherBlocks] }
        })
        return `<div class="markdown-steps">${blockHtml({ ...list, children: items }, resolveUrl, context)}</div>`
      }
      const callout = calloutHtml(node, resolveUrl, context, source)
      if (callout) return callout
      const startLine = node.position?.start?.line
      const singleLine = node.children?.length === 1 && marker?.type === 'paragraph'
        && startLine !== undefined && startLine === node.position?.end?.line
      const quoteClass = singleLine ? ' class="markdown-single-line-quote"' : ''
      return `<blockquote${quoteClass}>${children()}</blockquote>`
    }
    case 'list': {
      const tag = node.ordered ? 'ol' : 'ul'
      const start = node.ordered && node.start != null && node.start !== 1 ? ` start="${node.start}"` : ''
      let previousItem: MdastNode | undefined
      const items = (node.children ?? []).map((item) => {
        const previousEnd = previousItem?.position?.end?.offset
        const itemStart = item.position?.start?.offset
        const separator = source && previousEnd != null && itemStart != null ? source.slice(previousEnd, itemStart) : ''
        const lineBreaks = separator.match(/\r\n|\r|\n/g)?.length ?? 0
        const blankLines = Math.max(0, lineBreaks - 1)
        previousItem = item
        return blockHtml(item, resolveUrl, context, source, inList, blankLines)
      }).join('')
      return `<${tag}${start}>${items}</${tag}>`
    }
    case 'listItem': {
      const isTask = typeof node.checked === 'boolean'
      const taskClass = isTask ? ` class="task-item ${node.checked ? 'is-checked' : 'is-unchecked'}"` : ''
      const blankLineMargin = leadingBlankLines
        ? ` style="margin-block-start: ${leadingBlankLines * 1.72}em; margin-block-start: ${leadingBlankLines}lh"`
        : ''
      const checkbox = isTask ? `<span class="task-checkbox" role="checkbox" aria-checked="${node.checked}">${node.checked ? '✓' : ''}</span>` : ''
      return `<li${taskClass}${blankLineMargin}>${checkbox}${children()}</li>`
    }
    case 'code': return `<pre><code data-language="${escapeHtml(node.lang ?? 'text')}">${escapeHtml(node.value ?? '')}</code></pre>`
    case 'math': return `<div class="math-block">${renderMath(node.value ?? '', true)}</div>`
    case 'image': {
      const url = resolveUrl(node.url ?? '')
      const image = `<img src="${safeImageUrl(url)}" alt="${escapeHtml(node.title ?? node.alt ?? '')}" loading="eager" decoding="async"${imageReferrerPolicyAttribute(url)} />`
      if (!node.caption?.length) return image
      const caption = node.caption.map((child) => inlineHtml(child, false, resolveUrl, context)).join('')
      return `<figure class="markdown-image-figure">${image}<figcaption>${caption}</figcaption></figure>`
    }
    case 'thematicBreak': return '<hr />'
    case 'table': {
      const rows = node.children ?? []
      const columnCount = rows.reduce((count, row) => Math.max(count, row.children?.length ?? 0), 0)
      const renderRow = (row: MdastNode, cellTag: 'th' | 'td') => {
        const cells = (row.children ?? []).map((cell, index) => {
          const alignment = node.align?.[index]
          const style = alignment === 'left' || alignment === 'center' || alignment === 'right'
            ? ` style="text-align:${alignment}"` : ''
          const content = (cell.children ?? []).map(child => inlineHtml(child, false, resolveUrl, context)).join('')
          return `<${cellTag}${style}>${content}</${cellTag}>`
        })
        return `<tr>${cells.join('')}</tr>`
      }
      const [header, ...body] = rows
      return `<div class="table-scroll" data-table-columns="${columnCount}"><table>${header ? `<thead>${renderRow(header, 'th')}</thead>` : ''}${body.length ? `<tbody>${body.map((row) => renderRow(row, 'td')).join('')}</tbody>` : ''}</table></div>`
    }
    case 'html': return sanitizeRawHtml(node.value ?? '', resolveUrl)
    case 'footnoteDefinition': return ''
    case 'yaml':
    case 'toml': return ''
    default: return children() || inlineChildren()
  }
}

function sourceLeadingWhitespaceHtml(value: string): string {
  const leadingWhitespace = value.match(/^[ \t\u00a0]*/)?.[0] ?? ''
  return leadingWhitespace
    .replace(/ /g, '&nbsp;')
    .replace(/\t/g, '&nbsp;&nbsp;&nbsp;&nbsp;')
    .replace(/\u00a0/g, '&nbsp;')
}

function sourceLineIndentHtml(source: string, node: MdastNode): string[] {
  if (node.type !== 'paragraph') return []
  const start = node.position?.start?.offset
  const end = node.position?.end?.offset
  if (typeof start !== 'number' || typeof end !== 'number') return []

  const lineStart = source.lastIndexOf('\n', Math.max(0, start - 1)) + 1
  return source
    .slice(lineStart, end)
    .split(/\r?\n/)
    .map(sourceLeadingWhitespaceHtml)
}

function sourceIndentedHtml(html: string, source: string, node: MdastNode): string {
  const lineIndents = sourceLineIndentHtml(source, node)
  if (!lineIndents.length || !lineIndents.some(Boolean)) return html

  let lineIndex = 0
  return html
    .replace('<p>', `<p>${lineIndents[0] ?? ''}`)
    .replace(/<br \/>/g, (breakTag) => `${breakTag}${lineIndents[Math.min(++lineIndex, lineIndents.length - 1)] ?? ''}`)
}

export function blockHtmlWithSourceIndent(node: MdastNode, source: string, resolveUrl: MarkdownUrlResolver = (url) => url, context = createRenderContext()): string {
  return blockHtml(node, resolveUrl, context, source)
}

export function withWechatSearchTerms(node: MdastNode, source: string): MdastNode {
  if (node.type !== 'paragraph' || !node.children) return node
  const children = node.children.flatMap((child) => {
    if (child.type !== 'text' || !child.value || !child.position) return [child]
    const raw = source.slice(child.position.start?.offset, child.position.end?.offset)
    if (raw.includes('\\*')) return [child]
    const parts: MdastNode[] = []
    let cursor = 0
    // Older WeChat exports leave a trailing ** after English search terms.
    for (const match of child.value.matchAll(/(?<![\w*])([A-Za-z][\w.+#-]*(?: [A-Za-z0-9][\w.+#-]*){0,3})\*\*(?=$|[\s，。、；：！？）】,.!?;:)])/g)) {
      if (cursor < match.index) parts.push({ type: 'text', value: child.value.slice(cursor, match.index) })
      parts.push({ type: 'wechatSearchTerm', value: match[1] })
      cursor = match.index + match[0].length
    }
    if (!parts.length) return [child]
    if (cursor < child.value.length) parts.push({ type: 'text', value: child.value.slice(cursor) })
    return parts
  })
  return { ...node, children }
}

export function renderFootnotes(context: RenderContext, resolveUrl: MarkdownUrlResolver): string {
  if (!context.footnoteOrder.length) return ''
  const items = context.footnoteOrder.map((identifier, index) => {
    const definition = context.footnotes.get(identifier)
    const content = definition?.children?.map((child) => blockHtml(child, resolveUrl, context)).join('') ?? '<p>未找到脚注内容</p>'
    const backlinks = Array.from({ length: context.footnoteReferences.get(identifier) ?? 1 }, (_, occurrence) => `<a class="footnote-backref" href="#footnote-ref-${index + 1}${occurrence ? `-${occurrence + 1}` : ''}" aria-label="返回正文第 ${occurrence + 1} 处引用">↩</a>`).join(' ')
    return `<li id="footnote-${index + 1}">${content} ${backlinks}</li>`
  }).join('')
  return `<section class="markdown-footnotes"><h4>脚注</h4><ol>${items}</ol></section>`
}
