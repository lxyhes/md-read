// @vitest-environment happy-dom
import { expect, it } from 'vitest'
import { citationRange } from './citationHighlight'
import { citationChapter, citationRegionId, type KnowledgeCitation } from './knowledgeConversations'
import { parseMarkdown } from './parser'

it('matches a literal excerpt across formatting without rewriting the source', () => {
  const root = document.createElement('div')
  root.innerHTML = '<p>设置 <strong>retry[0]</strong>   为三次。其余不变。</p>'
  const html = root.innerHTML
  expect(citationRange(root, '…retry[0] 为三次。…')?.toString()).toBe('retry[0]   为三次。')
  expect(citationRange(root, '不存在')).toBeUndefined()
  expect(root.innerHTML).toBe(html)
})

it('finds the containing chapter and refuses an ambiguous relocation', () => {
  const source = parseMarkdown('book.md', '# 配置\n\n## 超时重试\n\n重试三次。')
  const citation: KnowledgeCitation = {
    index: 1, documentId: source.id, documentPath: source.path, documentTitle: source.title,
    sourceHash: source.sourceHash, regionId: source.regions[2].id, excerpt: '重试三次。',
  }
  expect(citationChapter(citation, source)).toBe('超时重试')
  const edited = parseMarkdown(source.path, '新内容\n\n' + source.source + '\n\n重试三次。')
  expect(citationRegionId(citation, [edited])).toBeNull()
  expect(citationChapter(citation, edited)).toBe('')
})
