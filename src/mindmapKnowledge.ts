import type { ReaderDocument, ReaderRegion } from './types'

type Concept = { key: string; label: string; score: number; occurrences: number }
export type KnowledgeRelation = {
  from: string
  to: string
  label: '公式要素' | '指向' | '原文共现'
  region: ReaderRegion
}

const ignored = new Set(['我们', '这个', '如何', '什么', '一个', '介绍', '内容', '案例', '总结', '方法', '课程', '文档', '可以', '没有', '自己', '问题', '情况', '事情', '大家', '一些', 'the', 'and', 'with'])
const conceptKey = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, '')
const chapterLabel = (text: string) => text.trim()
  .replace(/^(?:第[一二三四五六七八九十百零\d]+[章节篇]\s*|[一二三四五六七八九十百零\d]+[、.．)）]\s*)/, '')
  .replace(/\s*\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*$/, '')
  .replace(/^[「“《(（]+|[」”》)）]+$/g, '').trim()

export function buildMindmapKnowledge(document: ReaderDocument) {
  const concepts = new Map<string, Concept>()
  const explicit: KnowledgeRelation[] = []
  const regions = document.regions.filter(region => ['heading', 'paragraph', 'list', 'blockquote'].includes(region.type) && region.textContent.trim())
  const register = (value: string, score: number, allowSingle = false) => {
    const label = chapterLabel(value)
    const key = conceptKey(label)
    if (key.length < (allowSingle ? 1 : 2) || key.length > 18 || ignored.has(key) || !/\p{L}/u.test(key)) return undefined
    const existing = concepts.get(key)
    if (existing) existing.score = Math.min(15, existing.score + score)
    else concepts.set(key, { key, label, score, occurrences: 0 })
    return key
  }
  const addExplicit = (from: string | undefined, to: string | undefined, label: KnowledgeRelation['label'], region: ReaderRegion) => {
    if (from && to && from !== to) explicit.push({ from, to, label, region })
  }

  for (const match of document.source.matchAll(/\*\*([^*\n\r]{2,18})\*\*/g)) register(match[1], 2)
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity: 'word' }) : undefined
  for (const region of regions) {
    for (const term of region.textContent.matchAll(/\d+\s*(?:分钟|小时)\s*[\p{L}]{2,6}/gu)) register(term[0], 6)
    if (region.type === 'heading') {
      const title = chapterLabel(region.textContent)
      const [topic] = title.split(/[：:]/)
      register(topic, 3)
      if (segmenter) {
        const words = [...segmenter.segment(title)]
        for (const [index, word] of words.entries()) {
          if (!word.isWordLike) continue
          register(word.segment, 1)
          const next = words[index + 1]
          if (next?.isWordLike && /^[\p{Script=Han}]+$/u.test(word.segment + next.segment)) register(word.segment + next.segment, 2)
        }
      }
    }

    if (!/[×→]/.test(region.textContent)) continue
    for (const clause of region.textContent.split(/[。；;！？\n]/)) {
      const [subject, ...rest] = chapterLabel(clause).split(/[：:]/)
      const expression = rest.length ? rest.join('：') : subject
      if (expression.includes('→')) {
        const nodes = expression.split(/\s*→\s*/).map(term => register(term, 5))
        nodes.forEach((to, index) => addExplicit(nodes[index - 1], to, '指向', region))
      } else if (rest.length && expression.includes('×')) {
        const from = register(subject, 6)
        for (const term of expression.split(/[=＝]/, 1)[0].split(/\s*×\s*/)) {
          addExplicit(from, register(term.replace(/^一个\s*/, ''), 5, true), '公式要素', region)
        }
      }
    }
  }

  const candidates = [...concepts.values()].sort((a, b) => b.score - a.score).slice(0, 70)
  const pairs = new Map<string, KnowledgeRelation>()
  const pairKey = (from: string, to: string) => [from, to].sort().join('\0')
  const keys = new Set(candidates.map(concept => concept.key))
  for (const edge of explicit) {
    if (keys.has(edge.from) && keys.has(edge.to)) pairs.set(pairKey(edge.from, edge.to), edge)
  }

  for (const region of regions) {
    if (region.type === 'heading') continue
    const text = conceptKey(region.textContent)
    const present = candidates.filter(item => item.key.length >= 2 && text.includes(item.key))
    for (const concept of present) concept.occurrences += 1
    for (const [index, from] of present.entries()) {
      for (const to of present.slice(index + 1)) {
        if (from.key.includes(to.key) || to.key.includes(from.key)) continue
        const key = pairKey(from.key, to.key)
        if (!pairs.has(key)) pairs.set(key, { from: from.key, to: to.key, label: '原文共现', region })
      }
    }
  }

  const edges = [...pairs.values()]
  const weight = (key: string) => {
    const concept = concepts.get(key)!
    return concept.score + Math.min(concept.occurrences, 8) + Math.min(Math.max(concept.key.length - 2, 0), 5)
  }
  const relationPriority = { 公式要素: 30, 指向: 20, 原文共现: 0 }
  const edgeWeight = (edge: KnowledgeRelation) => relationPriority[edge.label] + (edge.region.type === 'heading' ? 6 : 0) + weight(edge.from) + weight(edge.to)
  edges.sort((a, b) => edgeWeight(b) - edgeWeight(a))
  const first = edges[0]
  if (!first) return { nodes: [], relations: [] }

  const picked = new Set([first.from, first.to])
  const relations = [first]
  for (const edge of edges) {
    if (picked.size >= 7) break
    const hasFrom = picked.has(edge.from)
    const hasTo = picked.has(edge.to)
    if (hasFrom === hasTo) continue
    const next = hasFrom ? edge.to : edge.from
    if (edge.label === '原文共现' && [...picked].some(key => key.includes(next) || next.includes(key))) continue
    picked.add(next)
    relations.push(edge)
  }
  for (const edge of edges) {
    if (relations.length >= 9) break
    if (picked.has(edge.from) && picked.has(edge.to) && !relations.includes(edge)) relations.push(edge)
  }
  return { nodes: [...picked].map(key => concepts.get(key)!), relations }
}

export function layoutMindmapKnowledge(graph: ReturnType<typeof buildMindmapKnowledge>) {
  type Branch = { key: string; edge?: KnowledgeRelation; children: Branch[]; leaves: number; depth: number }
  const positions = new Map<string, { x: number; y: number; branch: number; depth: number }>()
  const branches = new Map<KnowledgeRelation, number>()
  const core = graph.nodes[0]?.key
  if (!core) return { positions, branches, width: 0, height: 0 }

  const root: Branch = { key: core, children: [], leaves: 1, depth: 0 }
  const visited = new Set([core])
  const queue = [root]
  for (const parent of queue) {
    for (const relation of graph.relations) {
      const neighbor = relation.from === parent.key ? relation.to : relation.to === parent.key ? relation.from : undefined
      if (!neighbor || visited.has(neighbor)) continue
      const child: Branch = { key: neighbor, edge: relation, children: [], leaves: 1, depth: parent.depth + 1 }
      parent.children.push(child)
      queue.push(child)
      visited.add(neighbor)
    }
  }
  for (const node of [...queue].reverse()) {
    if (node.children.length) node.leaves = node.children.reduce((sum, child) => sum + child.leaves, 0)
  }

  const left: Branch[] = []
  const right: Branch[] = []
  let leftRows = 0
  let rightRows = 0
  const branchOrder = new Map(root.children.map((node, index) => [node, index + 1]))
  for (const branch of [...root.children].sort((a, b) => b.leaves - a.leaves)) {
    if (leftRows < rightRows) {
      left.push(branch)
      leftRows += branch.leaves
    } else {
      right.push(branch)
      rightRows += branch.leaves
    }
  }
  const depthOf = (branch: Branch): number => Math.max(branch.depth, ...branch.children.map(depthOf))
  const reach = (side: Branch[]) => Math.max(1, ...side.map(depthOf))
  const step = 156
  const row = 76
  const margin = 73
  const width = (reach(left) + reach(right)) * step + 2 * margin
  const height = Math.max(330, Math.max(leftRows, rightRows) * row + 52)
  const center = reach(left) * step + margin
  positions.set(core, { x: center, y: height / 2, branch: 0, depth: 0 })

  const place = (side: Branch[], direction: -1 | 1, rows: number) => {
    let cursor = (height - (rows - 1) * row) / 2
    function visit(node: Branch, branch: number) {
      const start = cursor
      if (node.children.length) {
        for (const child of node.children) visit(child, branch)
      } else {
        cursor += row
      }
      const x = center + direction * (node.depth * step + (node.depth === 1 ? Math.min(node.leaves - 1, 2) * 8 : 0))
      const y = (start + cursor - row) / 2
      positions.set(node.key, { x, y, branch, depth: node.depth })
      if (node.edge) branches.set(node.edge, branch)
    }
    for (const branch of side) visit(branch, branchOrder.get(branch)!)
  }
  place(left, -1, leftRows)
  place(right, 1, rightRows)
  return { positions, branches, width, height }
}
