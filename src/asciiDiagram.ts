import { formatPastedText, normalizeMixedOrderedListSource } from './pasteMarkdown'
import { normalizeLatexDelimiters } from './markdown/fragment'
import { markdownTableLineIndexes } from './markdown/processor'
import type { ReaderRegion } from './types'

type DiagramBox = {
  top: number
  bottom: number
  left: number
  right: number
  labels: string[]
}

type DiagramRelation = {
  source: string
  label: string
  target: string
}

export type AsciiTreeNode = {
  label: string
  href?: string
  linkText?: string
  detail?: string
  regionId?: string
  introImage?: Pick<ReaderRegion, 'id' | 'html'>
  blockPreview?: ReaderRegion
  children: AsciiTreeNode[]
}

type MarkdownHeading = { depth: number; label: string; href?: string; linkText?: string; line: number }

export function mindmapTrailingTimestamp(label: string) {
  const match = /(?:\s(\d{1,2}:\d{2}(?::\d{2})?)|\[(\d{1,2}:\d{2}(?::\d{2})?)\])$/.exec(label)
  return match?.index ? match : null
}

function decodeMindmapEntities(value: string) {
  return value
    .replace(/&#(?:x([\da-f]{1,6})|(\d{1,7}));/gi, (entity, hex: string | undefined, decimal: string | undefined) => {
      const codePoint = Number.parseInt(hex ?? decimal ?? '', hex ? 16 : 10)
      return Number.isFinite(codePoint) && codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : entity
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/\u00a0/g, ' ')
}

function mindmapLink(value: string) {
  const match = value.match(/\[(?:\*\*)?(\d{1,2}:\d{2})(?:\*\*)?\]\((https?:\/\/[^)\s]+)\)/i)
  if (!match) return undefined
  return {
    text: `[${match[1]}]`,
    index: match.index,
    href: match[2].replace(/\\&/g, '&').replace(/&amp;/gi, '&'),
  }
}

function mindmapText(value: string) {
  const decoded = decodeMindmapEntities(value)
  const line = decoded.trim()
  if (/^\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?$/.test(line)) return ''
  if (/^[-+*•◦▪]\s*$/.test(line)) return ''
  return decoded
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/<img\b[^>]*>/gi, '')
    .replace(/\[(?:\*\*)?(\d{1,2}:\d{2})(?:\*\*)?\]\([^)]*\)/g, '[$1]')
    .replace(/\[(\d{1,2}:\d{2})\]\([^)]*\)/g, '[$1]')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[\*_~`>#]/g, '')
    .replace(/^\|+|\|+$/g, '')
    .replace(/\s*\|\s*/g, ' · ')
    .replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+)/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function mindmapHeading(value: string) {
  return mindmapText(value)
    .replace(/\s*\(?\s*(https?:\/\/[^\s)]+)\s*\)?/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function mindmapHref(value: string) {
  return mindmapLink(value)?.href ?? value.match(/https?:\/\/[^\s)]+/i)?.[0]?.replace(/\\&/g, '&')
}

function mindmapSummary(lines: string[]) {
  const cleanedLines = lines.filter((line) => !/^\s*[-+*•◦▪]\s*$/.test(line))
  const text = cleanedLines.map(mindmapText).filter(Boolean).join(' ')
  const full = cleanedLines.join('\n').trim()
  if (!text && /!\[[^\]]*\]\(|<img\b/i.test(full)) return { preview: '图片', full }
  const characters = Array.from(text)
  return characters.length ? {
    preview: `${characters.slice(0, 72).join('')}${characters.length > 72 ? '…' : ''}`,
    full: full || text,
  } : null
}

export function scanMindmapHeadings(source: string, title: string): MarkdownHeading[] {
  const lines = source.split(/\r?\n/)
  const tableLines = markdownTableLineIndexes(source)
  const normalizedTitle = mindmapHeading(title)
  const headings: MarkdownHeading[] = []
  let openFence = ''
  for (const [lineIndex, line] of lines.entries()) {
    const fence = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
    if (openFence) {
      if (fence && fence[1][0] === openFence[0] && fence[1].length >= openFence.length && !fence[2].trim()) openFence = ''
      continue
    }
    if (fence && (fence[1][0] === '~' || !fence[2].includes('`'))) {
      openFence = fence[1]
      continue
    }
    if (tableLines.has(lineIndex)) continue
    const heading = line.match(/^\s*(#{1,6})\s+(.+?)\s*$/)
    const isNestedListItem = /^\s+[-+*]\s+/.test(line)
    if (isNestedListItem) continue
    const linkedTime = mindmapLink(line)
    const listContent = line.replace(/^\s*[-+*]\s+/, '')
    const bold = listContent.match(/^(?:\*\*|__)(.+?)(?:\*\*|__)\s*$/)
    const boldTitleBeforeLink = linkedTime && line.slice(0, linkedTime.index).match(/^\s*[-+*]?\s*(?:\*\*|__)([\s\S]*?)(?:\*\*|__)\s*$/)
    const isTimestampedBold = Boolean(bold && /(?:\[\s*\d{1,2}:\d{2}\s*\]|\b\d{1,2}:\d{2}\b)/.test(bold[1]))
    const match = heading
      ? { depth: heading[1].length, label: heading[2] }
      : boldTitleBeforeLink
        ? { depth: 2, label: `${boldTitleBeforeLink[1]} ${linkedTime?.text ?? ''}` }
        : bold && (listContent.startsWith('**') || listContent.startsWith('__') || isTimestampedBold)
          ? { depth: 2, label: bold[1] }
          : linkedTime
            ? { depth: 2, label: `${mindmapText(line.slice(0, linkedTime.index))} ${linkedTime.text}` }
        : null
    const label = match ? mindmapHeading(match.label) : ''
    const href = match ? mindmapHref(line) ?? mindmapHref(match.label) : undefined
    const linkText = linkedTime?.text ?? (href ? label.match(/\[\d{1,2}:\d{2}\]/)?.[0] : undefined)
    if (match && label && (label !== normalizedTitle || match.depth > 1)) headings.push({ depth: match.depth, label, href, linkText, line: lineIndex })
  }
  return headings
}

/** Build a compact outline tree from Markdown headings and standalone bold section labels. */
export function markdownToTree(source: string, title: string, regions: readonly ReaderRegion[] = []): AsciiTreeNode | null {
  const formatted = formatPastedText(source)
  const lines = formatted.split(/\r?\n/)
  const headings = scanMindmapHeadings(formatted, title)
  if (!headings.length) return null

  const root: AsciiTreeNode = { label: title || '未命名文档', children: [] }
  const titleRegion = regions.find(region => region.type === 'heading')
  const normalizedTitle = mindmapHeading(title)
  const documentTitleRegion = titleRegion && !headings.some(item => item.label === normalizedTitle) && mindmapHeading(titleRegion.textContent) === normalizedTitle ? titleRegion : undefined
  const rootRegion = documentTitleRegion ?? regions[0]
  if (rootRegion) root.regionId = rootRegion.id
  const regionSource = normalizeMixedOrderedListSource(normalizeLatexDelimiters(source)).source
  const sourceLabels = regions.flatMap(region => {
    if (region === documentTitleRegion) return []
    const raw = regionSource.slice(region.sourceStart, region.sourceEnd)
    if (region.type === 'heading') return [{ region, labels: [mindmapHeading(raw), mindmapHeading(region.textContent)] }]
    if (region.type !== 'paragraph' && region.type !== 'list' && region.type !== 'video') return []
    if (!/\*\*|__|\d:\d/.test(raw)) return []
    return formatPastedText(raw).split('\n').map(line => line.trim().replace(/^[-+*]\s+/, ''))
      .filter(line => /^(?:\*\*|__)/.test(line) || mindmapLink(line))
      .map(line => ({ region, labels: [mindmapHeading(line)] }))
  })
  let sourceIndex = 0
  const sections: { node: AsciiTreeNode; region?: ReaderRegion }[] = []
  const stack: Array<{ depth: number; node: AsciiTreeNode }> = [{ depth: 0, node: root }]
  const titleLine = lines.findIndex((line) => {
    const match = line.match(/^\s*#{1,6}\s+(.+?)\s*$/)
    return match ? mindmapHeading(match[1]) === normalizedTitle : false
  })
  const intro = mindmapSummary(lines.slice(titleLine >= 0 ? titleLine + 1 : 0, headings[0].line))
  for (const [index, heading] of headings.entries()) {
    while (stack.length > 1 && heading.depth <= stack[stack.length - 1].depth) stack.pop()
    const node: AsciiTreeNode = {
      label: heading.label,
      ...(heading.href ? { href: heading.href } : {}),
      ...(heading.linkText ? { linkText: heading.linkText } : {}),
      children: [],
    }
    let region: ReaderRegion | undefined
    for (let candidate = sourceIndex; candidate < sourceLabels.length; candidate += 1) {
      if (!sourceLabels[candidate].labels.includes(heading.label)) continue
      region = sourceLabels[candidate].region
      sourceIndex = candidate + 1
      break
    }
    const bodyEnd = headings[index + 1]?.line ?? lines.length
    const summary = mindmapSummary(lines.slice(heading.line + 1, bodyEnd))
    if (summary) node.children.push({ label: `内容：${summary.preview}`, detail: summary.full, children: [] })
    stack[stack.length - 1].node.children.push(node)
    stack.push({ depth: heading.depth, node })
    sections.push({ node, region })
  }
  let previousRegion = rootRegion
  for (const [index, { node, region }] of sections.entries()) {
    const next = sections[index + 1]
    const body = region && (!next || next.region) ? regions.slice(region.index + 1, next?.region?.index) : []
    const anchor = region ?? previousRegion
    if (anchor) node.regionId = anchor.id
    const summary = node.children.find(child => child.detail !== undefined)
    const summaryRegion = body[0] ?? anchor
    if (summary && summaryRegion) summary.regionId = summaryRegion.id
    const preview = body.find(block =>
      (block.type === 'code' && !block.asciiTree) || block.type === 'image' || ((block.type === 'math' || block.type === 'table') && block.html.length <= 24_000))
    if (preview) node.blockPreview = preview
    previousRegion = anchor
  }
  const firstSection = sections[0]?.region
  const introImage = firstSection && regions.find(region => region.type === 'image' && region.sourceEnd <= firstSection.sourceStart)
  if (intro || introImage) {
    const introRegion = intro ? regions[(documentTitleRegion?.index ?? -1) + 1] ?? rootRegion : introImage
    root.children.unshift({
      label: `导读：${intro?.preview ?? introImage?.textContent ?? '图片'}`,
      detail: intro?.full ?? (introImage && regionSource.slice(introImage.sourceStart, introImage.sourceEnd)),
      ...(introRegion ? { regionId: introRegion.id } : {}),
      ...(introImage ? { introImage: { id: introImage.id, html: introImage.html } } : {}),
      children: [],
    })
  }
  return root
}

const verticalChars = new Set(['│', '|', '┃'])
const cornerChars = new Set(['┌', '╭', '+'])
const topRightChars = new Set(['┐', '╮', '+'])
const bottomLeftChars = new Set(['└', '╰', '+'])
const bottomRightChars = new Set(['┘', '╯', '+'])

function isHorizontalLine(value: string) {
  return value.length > 1 && /^[─━═=\-┬┴┼]+$/.test(value)
}

function findRelations(lines: string[]): DiagramRelation[] {
  const relations: DiagramRelation[] = []
  const relationPattern = /^(.+?)\s+─{2,}\s*(.+?)\s+─{2,}[➝→⟶]\s*(.+?)\s*$/
  for (const line of lines) {
    const match = line.match(relationPattern)
    if (!match) continue
    const [, source, label, target] = match
    if (source && label && target) relations.push({ source: source.trim(), label: label.trim(), target: target.trim() })
  }
  return relations
}

function findBoxes(lines: string[]): DiagramBox[] {
  const boxes: DiagramBox[] = []
  for (let top = 0; top < lines.length; top += 1) {
    const line = lines[top]
    for (let left = 0; left < line.length - 2; left += 1) {
      if (!cornerChars.has(line[left])) continue
      for (let right = left + 2; right < line.length; right += 1) {
        if (!topRightChars.has(line[right]) || !isHorizontalLine(line.slice(left + 1, right))) continue
        for (let bottom = top + 2; bottom < Math.min(lines.length, top + 16); bottom += 1) {
          const bottomLine = lines[bottom]
          if (!bottomLeftChars.has(bottomLine[left]) || !bottomRightChars.has(bottomLine[right])) continue
          if (!isHorizontalLine(bottomLine.slice(left + 1, right))) continue
          const content = lines.slice(top + 1, bottom).filter((item) => verticalChars.has(item[left]))
          if (!content.length) continue
          const labels = content
            .map((item) => {
              const contentRight = Math.max(...Array.from(verticalChars).map((character) => item.lastIndexOf(character)))
              return item.slice(left + 1, contentRight > left ? contentRight : right).trim()
            })
            .filter(Boolean)
          if (!labels.length) continue
          boxes.push({ top, bottom, left, right, labels })
          break
        }
        break
      }
    }
  }
  return boxes.filter((box, index) => boxes.findIndex((candidate) => candidate.top === box.top && candidate.left === box.left && candidate.right === box.right) === index)
}

function edgeLabel(lines: string[]) {
  return lines
    .map((line) => line.replace(/[│|┃↓↑↕┆⋮→←]/g, '').replace(/[─━═=\-]/g, '').trim())
    .filter((line) => line && !/^[.·]+$/.test(line))[0] ?? ''
}

function isConnected(lines: string[]) {
  return lines.some((line) => /[│|┃↓↑↕┆⋮→←]/.test(line)) || Boolean(edgeLabel(lines))
}

function mermaidText(value: string) {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function mermaidLabel(value: string) {
  return value.split('<br/>').map((part) => `\u00a0${mermaidText(part)}\u00a0`).join('<br/>')
}

function mermaidEdgeLabel(value: string) {
  return `\u00a0${mermaidText(value)}\u00a0`
}

function nodeKey(value: string) {
  return value.trim().replace(/\s+/g, '').toLocaleLowerCase()
}

function nodeDisplay(value: string) {
  const parts = value.trim().split(/\s{2,}/).filter(Boolean)
  return { key: parts[0] || value.trim(), label: parts.join('<br/>') || value.trim() }
}

const treeBranchPattern = /^([\s│|]*)(?:[├└]─{2,}|\+--|\\--)[ \t]*(\S.*?)\s*$/
const treeGuidePattern = /^[\s│|]*$/

function treeLines(source: string) {
  return source.replace(/(?:&#x20;|&#32;|&nbsp;)/gi, ' ').replace(/\t/g, '    ').split(/\r?\n/)
}

export function isAsciiTreeBody(source: string) {
  return treeLines(source).every((line) => treeGuidePattern.test(line) || treeBranchPattern.test(line))
}

/** Parse Unicode directory trees into nested data instead of forcing them through Mermaid. */
export function asciiTreeToTree(source: string, sourceLines?: Map<AsciiTreeNode, number>): AsciiTreeNode | null {
  const lines = treeLines(source)
  const first = lines.findIndex((line) => !treeGuidePattern.test(line))
  if (first < 0) return null
  const rootless = treeBranchPattern.test(lines[first])

  const root: AsciiTreeNode = { label: rootless ? '目录树' : lines[first].trim(), children: [] }
  if (!rootless) sourceLines?.set(root, first)
  const stack: AsciiTreeNode[] = [root]
  let branchCount = 0
  for (let index = first + (rootless ? 0 : 1); index < lines.length; index++) {
    const line = lines[index]
    if (treeGuidePattern.test(line)) continue
    const match = line.match(treeBranchPattern)
    if (!match) return null
    const depth = Math.max(1, Math.ceil(match[1].length / 4) + 1)
    const parent = stack[depth - 1]
    if (!parent) return null
    const node: AsciiTreeNode = { label: match[2].trim(), children: [] }
    sourceLines?.set(node, index)
    parent.children.push(node)
    stack.length = depth
    stack.push(node)
    branchCount += 1
  }
  return branchCount >= (rootless ? 2 : 1) ? root : null
}

/** Convert the small box-and-arrow diagrams commonly pasted into Markdown code blocks. */
export function asciiDiagramToMermaid(source: string): string | null {
  const lines = source
    .replace(/(?:&#x20;|&#32;|&nbsp;)/gi, ' ')
    .replace(/\t/g, '    ')
    .split(/\r?\n/)
    .map((line) => line.trimStart())
  const boxes = findBoxes(lines).sort((a, b) => a.top - b.top || a.left - b.left)
  const relations = findRelations(lines)
  if (boxes.length < 2 && !relations.length) return null

  const nodes: Array<{ key: string; label: string }> = []
  const nodeIds = new Map<string, string>()
  const registerNode = (rawKey: string, rawLabel: string) => {
    const key = nodeKey(rawKey)
    if (!key) return ''
    const existing = nodes.find((node) => node.key === key)
    if (existing && rawLabel.length > existing.label.length) existing.label = rawLabel
    if (!existing) {
      nodes.push({ key, label: rawLabel })
      nodeIds.set(key, `n${nodes.length - 1}`)
    }
    return key
  }

  const edges: Array<{ from: string; to: string; label: string }> = []
  const seenEdges = new Set<string>()
  const addEdge = (from: string, to: string, label: string) => {
    const edgeKey = `${from}->${to}:${label}`
    if (!from || !to || seenEdges.has(edgeKey)) return
    seenEdges.add(edgeKey)
    edges.push({ from, to, label })
  }

  for (const box of boxes) registerNode(box.labels[0], box.labels.join('<br/>'))
  for (let index = 0; index < boxes.length - 1; index += 1) {
    const from = boxes[index]
    const to = boxes[index + 1]
    if (to.top <= from.bottom) continue
    const gap = lines.slice(from.bottom + 1, to.top)
    if (isConnected(gap)) addEdge(nodeKey(from.labels[0]), nodeKey(to.labels[0]), edgeLabel(gap))
  }
  for (const relation of relations) {
    const source = nodeDisplay(relation.source)
    const target = nodeDisplay(relation.target)
    const sourceKey = registerNode(source.key, source.label)
    const targetKey = registerNode(target.key, target.label)
    addEdge(sourceKey, targetKey, relation.label)
  }
  if (!edges.length) return null

  const direction = relations.length ? 'LR' : 'TD'
  const nodeLines = nodes.map(({ key, label }) => `  ${nodeIds.get(key)}["${mermaidLabel(label)}"]`)
  const links = edges.map(({ from, to, label }) => `  ${nodeIds.get(from)} -->${label ? `|${mermaidEdgeLabel(label)}|` : ''} ${nodeIds.get(to)}`)
  return [`flowchart ${direction}`, ...nodeLines, ...links].join('\n')
}
