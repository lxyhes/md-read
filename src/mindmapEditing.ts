import { scanMindmapHeadings, type AsciiTreeNode } from './asciiDiagram'
import { normalizeTimestampedHeadings } from './pasteMarkdown'
import type { ReaderDocument } from './types'

type Section = { start: number; end: number; depth: number; label: string }
export type MindmapEdit =
  | { kind: 'add' | 'rename'; path: string; name: string }
  | { kind: 'delete'; path: string }
  | { kind: 'move'; path: string; target: string; after: boolean }

const parentPath = (path: string) => path.slice(0, path.lastIndexOf('.'))
function frontMatterEnd(source: string) {
  const block = source.match(/^(?:\uFEFF)?(---|\+\+\+)[ \t]*(?:\r\n|\r|\n)[\s\S]*?^\1[ \t]*(?:\r\n|\r|\n|$)/m)
  return block?.index === 0 ? block[0].length : 0
}

/** Match the displayed outline against the original lines before using any source offsets. */
export function indexMindmapSections(document: ReaderDocument, tree: AsciiTreeNode | null) {
  const starts = [0]
  for (const match of document.source.matchAll(/\r\n|\r|\n/g)) starts.push(match.index + match[0].length)
  const original = document.source.replace(/\r\n|\r/g, '\n')
  const lines = original.split('\n')
  const firstContent = frontMatterEnd(document.source)
  const entries = scanMindmapHeadings(normalizeTimestampedHeadings(original), '')
    .filter(entry => starts[entry.line] >= firstContent && !/^(?: {4}|[ ]*\t)/.test(lines[entry.line]))
  const sections: Section[] = entries.map(entry => ({
    start: starts[entry.line],
    end: document.source.length,
    depth: entry.depth,
    label: entry.label,
  }))
  // Parsed headings such as Setext titles still delimit source sections when the map omits them.
  const startsInMap = new Set(sections.map(section => section.start))
  const parsedHeadingIds = new Set(document.regions.filter(region => region.type === 'heading').map(region => region.id))
  const hidden = document.headings
    .filter(heading => parsedHeadingIds.has(heading.regionId) && !startsInMap.has(heading.sourceLineStart))
    .map(heading => ({ start: heading.sourceLineStart, end: document.source.length, depth: heading.depth, label: heading.text }))
  const stack: Section[] = []
  for (const section of [...sections, ...hidden].sort((a, b) => a.start - b.start)) {
    while (stack.length && stack[stack.length - 1].depth >= section.depth) stack.pop()!.end = section.start
    stack.push(section)
  }

  const paths: { path: string; label: string }[] = []
  function collect(node: AsciiTreeNode, path: string) {
    if (node.detail !== undefined) return
    paths.push({ path, label: node.label })
    node.children.forEach((child, index) => collect(child, `${path}.${index}`))
  }
  tree?.children.forEach((node, index) => collect(node, `0.${index}`))
  const visible = sections.filter(section => section.label !== document.title.trim())
  if (visible.length !== paths.length || paths.some(({ label }, index) => label !== visible[index].label)) return null
  const lineage: { path: string; depth: number }[] = []
  const byPath = new Map<string, Section>()
  for (const [index, { path }] of paths.entries()) {
    const section = visible[index]
    while (lineage.length && lineage[lineage.length - 1].depth >= section.depth) lineage.pop()
    if ((lineage.at(-1)?.path ?? '0') !== parentPath(path)) return null
    lineage.push({ path, depth: section.depth })
    byPath.set(path, section)
  }
  const titleStart = document.headings[0]?.sourceLineStart
  const title = sections.find(section => section.start === titleStart && section.label === document.title.trim())
  if (title) byPath.set('0', title)
  return byPath
}

function titleParts(line: string) {
  const bold = line.match(/^([ \t]*(?:[-+*][ \t]+)?)(\*\*|__)(.+?)\2(?=[ \t]*(?:$|\[))/)
  const prefix = bold ? bold[1] + bold[2] : line.match(/^ {0,3}#{1,6}[ \t]+|^[ \t]*(?:[-+*][ \t]+)?/)?.[0] ?? ''
  const closing = bold ? bold[2] + line.slice(bold[0].length) : line.match(/(?:[ \t]+#+)?[ \t]*$/)?.[0] ?? ''
  const content = line.slice(prefix.length, line.length - closing.length)
  const time = content.match(/(?:[ \t]+(?:\[(?:\*\*)?\d{1,2}:\d{2}(?:\*\*)?\](?:[ \t]*\(https?:\/\/[^)]*\))?|\d{1,2}:\d{2}(?::\d{2})?))[ \t]*$/i)?.[0] ?? ''
  return { prefix, name: content.slice(0, content.length - time.length).trim(), suffix: time + closing }
}

export function mindmapSectionName(source: string, section: Section) {
  return titleParts(source.slice(section.start, section.end).split(/\r\n|\r|\n/, 1)[0]).name
}

export function mindmapSibling(sections: ReadonlyMap<string, Section>, path: string, direction: -1 | 1) {
  const current = sections.get(path)
  const parent = parentPath(path)
  if (!current || !parent) return undefined
  const siblings = [...sections].filter(([key]) => parentPath(key) === parent)
  const neighbor = siblings[siblings.findIndex(([key]) => key === path) + direction]
  if (!neighbor || neighbor[1].depth !== current.depth) return undefined
  if (direction === -1 ? neighbor[1].end === current.start : current.end === neighbor[1].start) return neighbor[0]
}

export function canMoveMindmapSection(sections: ReadonlyMap<string, Section>, path: string, target: string) {
  const from = sections.get(path)
  const to = sections.get(target)
  return Boolean(path !== target && path !== '0' && parentPath(path) === parentPath(target) && from && to && from.depth === to.depth)
}

type EditResult = { source: string; selectedStart?: number; mapStart: (offset: number) => number | undefined }

export function editMindmapSource(document: ReaderDocument, sections: ReadonlyMap<string, Section>, edit: MindmapEdit): EditResult {
  const { source } = document
  const section = sections.get(edit.path)
  const newline = source.match(/\r\n|\r|\n/)?.[0] ?? '\n'
  const name = 'name' in edit ? edit.name.trim() : ''
  if ('name' in edit && (!name || /[\r\n]/.test(name) || !/[\p{L}\p{N}\p{S}]/u.test(name))) {
    throw new Error('请输入单行节点名称')
  }
  if ('name' in edit && edit.path !== '0' && name === document.title.trim()) throw new Error('节点名称不能与文档标题相同')

  function splice(start: number, end: number, text: string, selectedStart?: number): EditResult {
    return {
      source: source.slice(0, start) + text + source.slice(end),
      selectedStart,
      mapStart: offset => offset < start ? offset : offset >= end ? offset + text.length - (end - start) : undefined,
    }
  }

  if (edit.kind === 'add') {
    if (!section && edit.path !== '0') throw new Error('无法定位此节点的 Markdown 标题')
    const topLevel = [...sections].filter(([path]) => parentPath(path) === '0')
    const depth = edit.path === '0'
      ? topLevel.at(-1)?.[1].depth ?? Math.min(6, (section?.depth ?? 1) + 1)
      : section!.depth + 1
    if (depth > 6) throw new Error('Markdown 标题最多支持六级')
    const start = edit.path === '0' ? source.length : section!.end
    const previous = source.slice(0, start)
    const separator = !previous || /(?:\r\n|\r|\n)[ \t]*(?:\r\n|\r|\n)$/.test(previous) ? ''
      : previous.endsWith(newline) ? newline : newline.repeat(2)
    const heading = `${'#'.repeat(depth)} ${name}`
    const addition = separator + heading + newline.repeat(start < source.length ? 2 : 1)
    const result = splice(start, start, addition, start + separator.length)
    if (document.regions.some(region => region.type === 'heading')) return result
    // Establish a document title so the new heading remains a child on the next parse.
    const offset = frontMatterEnd(source)
    const breakAfterFrontMatter = offset && !source.slice(0, offset).endsWith(newline) ? newline.repeat(2) : ''
    const title = `${breakAfterFrontMatter}# ${document.title.replace(/[\r\n]/g, ' ')}${newline.repeat(2)}`
    return {
      source: result.source.slice(0, offset) + title + result.source.slice(offset),
      selectedStart: result.selectedStart! + title.length,
      mapStart: position => result.mapStart(position)! + (position >= offset ? title.length : 0),
    }
  }

  if (!section) throw new Error('无法编辑此节点的 Markdown 标题')
  if (edit.kind === 'rename') {
    const line = source.slice(section.start, section.end).split(/\r\n|\r|\n/, 1)[0]
    const { prefix, suffix } = titleParts(line)
    const replacement = prefix + name + suffix
    const heading = scanMindmapHeadings(normalizeTimestampedHeadings(replacement), '')[0]
    // A plain timestamp title can stop being recognized when its language changes.
    const text = !heading && section.depth === 2 && suffix.trim()
      ? `${prefix}**${name}${suffix.trimEnd()}**`
      : replacement
    const result = splice(section.start, section.start + line.length, text, section.start)
    const mapStart = result.mapStart
    return { ...result, mapStart: offset => offset === section.start ? offset : mapStart(offset) }
  }
  if (edit.kind === 'delete') {
    if (edit.path === '0') throw new Error('请保留文档根节点')
    return splice(section.start, section.end, '', sections.get(parentPath(edit.path))?.start)
  }

  if (edit.kind !== 'move' || !canMoveMindmapSection(sections, edit.path, edit.target)) {
    throw new Error('只能调整同级节点的顺序')
  }
  const parent = parentPath(edit.path)
  const siblings = [...sections].filter(([key]) => parentPath(key) === parent)
  const from = siblings.findIndex(([path]) => path === edit.path)
  const target = siblings.findIndex(([path]) => path === edit.target)
  const destination = target + Number(edit.after) - Number(from < target)
  if (destination === from) return { source, selectedStart: section.start, mapStart: offset => offset }
  const low = Math.min(from, destination)
  const high = Math.max(from, destination)
  const range = siblings.slice(low, high + 1).map(([, item]) => item)
  if (range.some((item, index) => item.depth !== section.depth || (index > 0 && range[index - 1].end !== item.start))) {
    throw new Error('这些标题之间有不同层级的内容，无法直接调整顺序')
  }
  const blocks = range.map(item => {
    const text = source.slice(item.start, item.end)
    const separator = text.match(/(?:(?:\r\n|\r|\n)[ \t]*)+$/)?.[0] ?? ''
    return { item, text: text.slice(0, text.length - separator.length), separator }
  })
  const reordered = [...blocks]
  reordered.splice(destination - low, 0, reordered.splice(from - low, 1)[0])
  let offset = range[0].start
  const offsets = new Map<Section, number>()
  const text = reordered.map((block, index) => {
    offsets.set(block.item, offset)
    const chunk = block.text + blocks[index].separator
    offset += chunk.length
    return chunk
  }).join('')
  const start = range[0].start
  const end = range[range.length - 1].end
  return {
    source: source.slice(0, start) + text + source.slice(end),
    selectedStart: offsets.get(section),
    mapStart(position) {
      const block = range.find(item => position >= item.start && position < item.end)
      return block ? offsets.get(block)! + position - block.start : position
    },
  }
}
