import { parseInWorker } from './markdown/parseWorker'
import type { HeadingItem, ReaderDocument, ReaderRegion, ReaderRegionType } from './types'
import { blockHtmlWithSourceIndent, renderFootnotes, renderVideoNode, withWechatSearchTerms } from './markdown/render'
import { createRenderContext, nodeText, renderMath, resolveMarkdownReferences, type MarkdownUrlResolver, type MdastNode } from './markdown/shared'
import { formatPastedText, isLikelyProseBlock, normalizeMixedOrderedListSource } from './pasteMarkdown'
import { asciiTreeToTree, isAsciiTreeBody, type AsciiTreeNode } from './asciiDiagram'
import { restoreWechatLinks, attachImageCaptions, isTimestampedParagraph, markdownProcessor as processor, normalizeArticleStrong, normalizeLatexDelimiters, normalizeMixedOrderedLists, promoteStandaloneImageLinks, promoteTimestampedParagraphs, removeEmptyListItems, restoreClipboardCodeCards, restoreSplitStepsLists } from './markdown/fragment'

export type { MarkdownUrlResolver } from './markdown/shared'
export { makeImplicitMarkdownHeadingsExplicit, renderMarkdownFragment } from './markdown/fragment'

export function hashText(value: string): string {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function mermaidCode(node: MdastNode): string | null {
  if (node.type !== 'code') return null
  if (/^(?:mermaid|mmd)$/i.test(node.lang?.trim() ?? '')) return node.value ?? ''
  const value = (node.value ?? '').trim()
  const match = value.match(/^(?:`{3}|~~~)\s*mermaid[^\r\n]*\r?\n([\s\S]*?)\r?\n(?:`{3}|~~~)$/i)
  return match?.[1] ?? null
}

function gitlabMathCode(node: MdastNode): string | null {
  return node.type === 'code' && node.lang?.trim().toLowerCase() === 'math' ? node.value ?? '' : null
}

function frontMatterTitle(source: string): string {
  const body = source.match(/^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/)?.[1]
  const value = body?.match(/^title\s*:\s*(.+?)\s*$/im)?.[1]?.trim() ?? ''
  return value.replace(/^(?:"(.*)"|'(.*)')$/, '$1$2').trim()
}

function imageNode(node: MdastNode): MdastNode | null {
  if (node.type === 'image') return node
  if (node.type === 'paragraph' && node.children?.length === 1 && node.children[0]?.type === 'image') return node.children[0]
  return null
}

function videoNode(node: MdastNode): MdastNode | null {
  if (node.type !== 'paragraph' || node.children?.length !== 1) return null
  const link = node.children[0]
  if (link?.type !== 'link') return null
  const label = nodeText(link).trim().toLowerCase()
  return label === '视频' || label === 'video' || /\.(?:mp4|webm|mov|m4v|ogv|ogg)(?:[?#].*)?$/i.test(link.url ?? '') ? link : null
}

function regionType(node: MdastNode): ReaderRegionType {
  if (mermaidCode(node) !== null) return 'mermaid'
  if (gitlabMathCode(node) !== null) return 'math'
  if (videoNode(node)) return 'video'
  if (imageNode(node)) return 'image'
  if (node.type === 'table') return 'table'
  if (node.type === 'math') return 'math'
  if (node.type === 'thematicBreak') return 'thematic-break'
  return node.type as ReaderRegionType
}

function codeTree(node: MdastNode, sourceLines?: Map<AsciiTreeNode, number>) {
  return node.type === 'code' && /^(?:plain|plaintext|text|txt|markdown|md)?$/i.test(node.lang?.trim() ?? '')
    ? asciiTreeToTree(node.value ?? '', sourceLines)
    : null
}

export type DirectoryTreeLocation = {
  startLine: number
  endLine: number
  bodyLine: number
  root: AsciiTreeNode
  sourceLines: ReadonlyMap<AsciiTreeNode, number>
}

const directoryTreeMarker = /(?:[├└]─{2}|[+\\]--)/

export function editorDirectoryTrees(source: string): DirectoryTreeLocation[] {
  if (!directoryTreeMarker.test(source)) return []
  // Reader normalization can shift lines. Locate nodes in the original draft.
  const markdown = processor.parse(source) as unknown as MdastNode
  restorePlainTrees(markdown, source)
  return (markdown.children ?? []).flatMap(node => {
    const { start, end } = node.position ?? {}
    if (!start?.line || !end?.line) return []
    const sourceLines = new Map<AsciiTreeNode, number>()
    const root = codeTree(node, sourceLines)
    if (!root) return []
    const fenced = /^(?:`{3,}|~{3,})/.test(source.slice(start.offset, end.offset))
    return [{ startLine: start.line, endLine: end.line, bodyLine: start.line + Number(fenced), root, sourceLines }]
  })
}

function restorePlainTrees(tree: MdastNode, source: string) {
  if (!directoryTreeMarker.test(source)) return
  const children = tree.children ?? []
  const restored: MdastNode[] = []
  const treeBody = (node: MdastNode) => {
    if (node.type !== 'paragraph' && node.type !== 'code') return false
    const { start, end } = node.position ?? {}
    return start?.offset != null && end?.offset != null && isAsciiTreeBody(source.slice(start.offset, end.offset))
  }

  for (let index = 0; index < children.length; index += 1) {
    const node = children[index]
    if (!treeBody(node)) {
      restored.push(node)
      continue
    }
    let next = index + 1
    while (next < children.length && treeBody(children[next])) next += 1
    const start = node.position?.start
    const end = children[next - 1].position?.end
    const value = source.slice(start?.offset, end?.offset)
    if (asciiTreeToTree(value)) restored.push({ type: 'code', value, position: { start, end } })
    else restored.push(...children.slice(index, next))
    index = next - 1
  }
  tree.children = restored
}

function restoreTimestampedLists(tree: MdastNode) {
  const children = tree.children ?? []
  const restored: MdastNode[] = []
  let sectionParagraphs: MdastNode[] = []
  let inTimestampedSection = false

  const flush = () => {
    if (!sectionParagraphs.length) return
    if (sectionParagraphs.length < 2) {
      restored.push(...sectionParagraphs)
    } else {
      restored.push({
        type: 'list',
        ordered: false,
        children: sectionParagraphs.map((paragraph) => ({ type: 'listItem', children: [paragraph], position: paragraph.position })),
        position: { start: sectionParagraphs[0]?.position?.start, end: sectionParagraphs.at(-1)?.position?.end },
      })
    }
    sectionParagraphs = []
  }

  for (const node of children) {
    if (isTimestampedParagraph(node)) {
      flush()
      restored.push(node)
      inTimestampedSection = true
      continue
    }
    if (inTimestampedSection && node.type === 'paragraph') {
      sectionParagraphs.push(node)
      continue
    }
    flush()
    restored.push(node)
    inTimestampedSection = false
  }
  flush()
  tree.children = restored
}

function restoreTimestampedListHeadings(tree: MdastNode) {
  const children = tree.children ?? []
  const chapterText = (item: MdastNode) => {
    const first = item.type === 'listItem' ? item.children?.[0] : null
    const text = first?.type === 'paragraph' ? nodeText(first).replace(/\s+/g, ' ').trim() : ''
    return text.length <= 64 && /^[\u3400-\u9fff].+?\s+\d{1,2}:\d{2}(?::\d{2})?$/.test(text) ? first : null
  }
  const timestampedChapters = children.flatMap((node) => node.type === 'list' ? node.children ?? [] : []).filter(chapterText)
  if (timestampedChapters.length < 2) return

  const restored: MdastNode[] = []
  for (const node of children) {
    if (node.type !== 'list' || !node.children?.some(chapterText)) {
      restored.push(node)
      continue
    }
    // A fully nested chapter list already expresses its hierarchy in Markdown.
    if (node.children.every((item) => chapterText(item) && item.children?.some((child) => child.type === 'list'))) {
      restored.push(...node.children.map((item, index) => ({ ...node, start: node.ordered ? (node.start ?? 1) + index : node.start, children: [item], position: item.position })))
      continue
    }
    let items: MdastNode[] = []
    let itemsStart = 0
    const flush = () => {
      if (items.length) restored.push({ ...node, start: node.ordered ? (node.start ?? 1) + itemsStart : node.start, children: items, position: { start: items[0].position?.start, end: items.at(-1)?.position?.end } })
      items = []
    }
    for (const [index, item] of node.children.entries()) {
      const chapter = chapterText(item)
      if (!chapter) {
        if (!items.length) itemsStart = index
        items.push(item)
        continue
      }
      flush()
      restored.push({ type: 'heading', depth: 3, children: chapter.children, position: chapter.position ?? item.position })
      restored.push(...(item.children ?? []).slice(1))
    }
    flush()
  }
  tree.children = restored
}

function offsetNodePosition(node: MdastNode, offset: number): MdastNode {
  if (!node.position) return node
  return {
    ...node,
    position: {
      start: node.position.start ? { ...node.position.start, offset: (node.position.start.offset ?? 0) + offset } : undefined,
      end: node.position.end ? { ...node.position.end, offset: (node.position.end.offset ?? 0) + offset } : undefined,
    },
    children: node.children?.map((child) => offsetNodePosition(child, offset)),
  }
}

function expandProseCodeBlock(node: MdastNode, source: string): MdastNode[] {
  const language = node.lang?.trim() ?? ''
  if (node.type !== 'code' || !/^(?:plain|plaintext|text|txt)?$/i.test(language)
    || !isLikelyProseBlock(node.value ?? '') || codeTree(node)) return [node]
  const value = formatPastedText(node.value ?? '')
  const innerTree = processor.parse(value) as unknown as MdastNode
  resolveMarkdownReferences(innerTree)
  normalizeArticleStrong(innerTree, value)
  const nodeStart = node.position?.start?.offset ?? 0
  const nodeEnd = node.position?.end?.offset ?? nodeStart
  const valueOffset = source.slice(nodeStart, nodeEnd).indexOf(value)
  const base = valueOffset >= 0 ? nodeStart + valueOffset : nodeStart
  const innerNodes = (innerTree.children ?? []).map((child) => offsetNodePosition(child, base))
  return innerNodes.length ? innerNodes : [{ type: 'paragraph', children: [{ type: 'text', value }], position: node.position }]
}

function normalizeSource(source: string) {
  return normalizeMixedOrderedListSource(normalizeLatexDelimiters(source)).source
}

export function parseMarkdown(path: string, source: string, resolveUrl: MarkdownUrlResolver = (url) => url, { renderHtml = true } = {}): ReaderDocument {
  const normalized = normalizeSource(source)
  return renderDocument(path, source, resolveUrl, renderHtml, normalized, processor.parse(normalized) as unknown as MdastNode)
}

export async function parseMarkdownAsync(path: string, source: string, resolveUrl: MarkdownUrlResolver = url => url, renderHtml = true, signal?: AbortSignal) {
  const normalized = normalizeSource(source)
  const tree = await parseInWorker(normalized, signal)
  signal?.throwIfAborted()
  return renderDocument(path, source, resolveUrl, renderHtml, normalized, tree ?? processor.parse(normalized) as unknown as MdastNode)
}

function renderDocument(path: string, source: string, resolveUrl: MarkdownUrlResolver, renderHtml: boolean, normalizedSource: string, tree: MdastNode): ReaderDocument {
  restoreWechatLinks(tree, normalizedSource)
  restorePlainTrees(tree, normalizedSource)
  resolveMarkdownReferences(tree)
  promoteStandaloneImageLinks(tree)
  attachImageCaptions(tree)
  normalizeMixedOrderedLists(tree)
  promoteTimestampedParagraphs(tree)
  restoreTimestampedLists(tree)
  restoreTimestampedListHeadings(tree)
  removeEmptyListItems(tree)
  restoreSplitStepsLists(tree, normalizedSource)
  normalizeArticleStrong(tree, normalizedSource)
  restoreClipboardCodeCards(tree, normalizedSource)
  const documentId = `doc_${hashText(path)}`
  const regions: ReaderRegion[] = []
  const headings: HeadingItem[] = []
  const sourceLineBreaks = source.matchAll(/\r\n?|\n/g)
  let normalizedLineEnd = normalizedSource.indexOf('\n')
  let sourceLineStart = 0
  let documentTitle = ''
  const children = tree.children ?? []
  const hasWechatMedia = renderHtml && children.some(node => /^https?:\/\/(?:wx\.qlogo\.cn|mmbiz[\w.-]*\.qpic\.cn)\//i.test(imageNode(node)?.url ?? ''))
  const context = renderHtml ? createRenderContext(
    new Map(children.filter((node) => node.type === 'footnoteDefinition' && (node.identifier ?? node.label)).map((node) => [node.identifier ?? node.label ?? '', node])),
    children.filter((node) => node.type === 'heading').map((node, index) => ({ id: `moyue-heading-${index + 1}`, text: nodeText(node), depth: node.depth ?? 1 })),
  ) : undefined

  children.flatMap((node) => expandProseCodeBlock(node, normalizedSource)).forEach((node) => {
    if (node.type === 'yaml' || node.type === 'toml' || node.type === 'footnoteDefinition') return
    const type = regionType(node)
    const diagramCode = type === 'mermaid' ? mermaidCode(node) ?? '' : null
    const mathCode = type === 'math' ? gitlabMathCode(node) : null
    const imageCaption = type === 'image' ? imageNode(node)?.caption?.map(nodeText).join('') : undefined
    const textContent = (diagramCode ?? mathCode ?? imageCaption ?? nodeText(node)).trim()
    const start = node.position?.start?.offset ?? 0
    const end = node.position?.end?.offset ?? start + textContent.length
    const id = `reg_${hashText(`${path}:${node.type}:${start}:${end}:${textContent.slice(0, 120)}`)}`
    const metadata: Record<string, unknown> = {}
    if (node.lang) metadata.language = node.lang
    if (type === 'mermaid') metadata.code = diagramCode ?? ''
    if (type === 'table') metadata.tableRows = (node.children ?? []).map(row => (row.children ?? []).map(nodeText).join(' | '))
    if (type === 'image') metadata.url = resolveUrl(imageNode(node)?.url ?? '')
    if (type === 'video') metadata.url = resolveUrl(videoNode(node)?.url ?? '')
    if (type === 'paragraph' && textContent.length <= 32 && /^[^\r\n]+[:：]$/.test(textContent)) {
      const [label, punctuation, ...rest] = node.children ?? []
      if (label?.type === 'strong' && !rest.length
        && (!punctuation || (punctuation.type === 'text' && /^\s*[:：]$/.test(punctuation.value ?? '')))) {
        metadata.noteLabel = true
      }
    }
    const html = !context ? '' : type === 'video'
      ? renderVideoNode(videoNode(node) ?? { type: 'link', url: String(metadata.url ?? ''), title: null, children: [] }, resolveUrl, textContent || '视频')
      : mathCode !== null ? `<div class="math-block">${renderMath(mathCode, true)}</div>`
      : blockHtmlWithSourceIndent(hasWechatMedia ? withWechatSearchTerms(node, normalizedSource) : node, normalizedSource, resolveUrl, context)
    const region: ReaderRegion = {
      id, documentId, type, index: regions.length, textContent, sourceStart: start, sourceEnd: end,
      html, metadata, asciiTree: type === 'code' ? codeTree(node) ?? undefined : undefined
    }
    regions.push(region)
    if (type === 'heading' && !documentTitle) documentTitle = textContent
    const depth = type === 'heading' ? node.depth ?? 1
      : node.children?.length === 1 && node.children[0]?.type === 'strong' && isTimestampedParagraph(node) ? 2 : null
    if (depth === null) return
    // Normalization changes character offsets but preserves the order of source lines.
    while (normalizedLineEnd >= 0 && normalizedLineEnd < start) {
      const lineBreak = sourceLineBreaks.next().value
      if (lineBreak) sourceLineStart = lineBreak.index + lineBreak[0].length
      normalizedLineEnd = normalizedSource.indexOf('\n', normalizedLineEnd + 1)
    }
    headings.push({ id: `heading_${hashText(`${id}:${textContent}`)}`, text: textContent, depth, regionId: id, sourceLineStart })
  })

  const footnotesHtml = context && renderFootnotes(context, resolveUrl)
  if (footnotesHtml) {
    const id = `reg_${hashText(`${path}:footnotes:${source.length}`)}`
    regions.push({ id, documentId, type: 'footnotes', index: regions.length, textContent: '脚注', sourceStart: source.length, sourceEnd: source.length, html: footnotesHtml, metadata: {} })
  }

  const title = documentTitle || frontMatterTitle(source) || path.split(/[\\/]/).pop()?.replace(/\.qmd$/i, '').replace(/\.markdown?$/i, '') || '未命名文档'
  const wordCount = source.replace(/```[\s\S]*?```/g, '').trim().length
  return {
    id: documentId,
    path,
    title,
    headings,
    regions,
    wordCount,
    estimatedReadMinutes: Math.max(1, Math.ceil(wordCount / 420)),
    sourceHash: hashText(source),
    source,
    updatedAt: Date.now()
  }
}
