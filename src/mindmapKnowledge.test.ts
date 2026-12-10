import { expect, it } from 'vitest'
import { buildMindmapKnowledge, layoutMindmapKnowledge, type KnowledgeRelation } from './mindmapKnowledge'
import { parseMarkdown } from './parser'

it('retains explicit formula and flow evidence in a connected graph', () => {
  const document = parseMarkdown('course.md', '# 副业课程\n\n## 副业公式：人 × 场景 × 结果 05:51\n\n场景选择 → 用户访谈 → 验证结果。\n\n**真实场景**与验证结果需要一起确认。')
  const graph = buildMindmapKnowledge(document)
  expect(graph.relations).toContainEqual(expect.objectContaining({
    from: '副业公式', to: '场景', label: '公式要素',
    region: expect.objectContaining({ textContent: expect.stringContaining('人 × 场景 × 结果') }),
  }))
  for (const edge of graph.relations) {
    const source = edge.region.textContent.normalize('NFKC').replace(/\s+/g, '').toLowerCase()
    expect(source).toContain(edge.from)
    expect(source).toContain(edge.to)
  }
})

it('does not infer a relation from two disconnected chapters or a code block', () => {
  const document = parseMarkdown('separate.md', '# 手册\n\n## 访谈提纲\n\n## 交付清单\n\n```text\n访谈提纲 → 交付清单\n```')
  expect(buildMindmapKnowledge(document)).toEqual({ nodes: [], relations: [] })
})

it('lays out related nodes as branches and keeps auxiliary links separate', () => {
  const region = parseMarkdown('layout.md', '# 示例').regions[0]
  const relation = (from: string, to: string): KnowledgeRelation => ({ from, to, label: '原文共现', region })
  const main = relation('中心', '主枝')
  const child = relation('主枝', '子枝')
  const opposite = relation('中心', '另一枝')
  const cross = relation('子枝', '另一枝')
  const nodes = ['中心', '主枝', '子枝', '另一枝'].map(key => ({ key, label: key, score: 1, occurrences: 1 }))
  const { positions, branches } = layoutMindmapKnowledge({ nodes, relations: [main, child, opposite, cross] })
  const root = positions.get('中心')!
  const first = positions.get('主枝')!
  const leaf = positions.get('子枝')!
  const other = positions.get('另一枝')!
  expect(first.x).toBeGreaterThan(root.x)
  expect(leaf.x).toBeGreaterThan(first.x)
  expect(other.x).toBeLessThan(root.x)
  expect(leaf.depth).toBe(2)
  expect(branches.get(main)).toBe(branches.get(child))
  expect(branches.has(cross)).toBe(false)
})
