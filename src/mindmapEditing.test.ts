import { expect, it } from 'vitest'
import { markdownToTree } from './asciiDiagram'
import { editMindmapSource, indexMindmapSections } from './mindmapEditing'
import { parseMarkdown } from './parser'

function load(source: string) {
  const document = parseMarkdown('课程.md', source)
  const tree = markdownToTree(source, document.title, document.regions)
  const sections = indexMindmapSections(document, tree)
  expect(sections).not.toBeNull()
  return { document, sections: sections! }
}

it('keeps timestamp links outside a bold chapter title when renaming', () => {
  const source = '# 课程\n\n- **开场等待** [**00:00**](https://example.com/watch?t=0)\n\n设备调试\n\n- **正课 00:42**'
  const { document, sections } = load(source)
  const result = editMindmapSource(document, sections, { kind: 'rename', path: '0.0', name: '开场准备' })
  expect(result.source).toBe(source.replace('开场等待', '开场准备'))
})

it('keeps a plain timestamp section visible when its title changes language', () => {
  const source = '# 课程\n\n开场等待 00:00\n\n这里是正文'
  const { document, sections } = load(source)
  const result = editMindmapSource(document, sections, { kind: 'rename', path: '0.0', name: 'Introduction' })
  expect(result.source).toBe(source.replace('开场等待 00:00', '**Introduction 00:00**'))
  expect(markdownToTree(result.source, '课程')?.children[0].label).toBe('Introduction 00:00')
})

it('keeps following Setext sections and their body when removing an ATX section', () => {
  const { document, sections } = load('# 课程\n\n## 开场\n\n待删除正文\n\n下一节\n------\n\n保留的正文\n')
  const result = editMindmapSource(document, sections, { kind: 'delete', path: '0.0' })
  expect(result.source).toBe('# 课程\n\n下一节\n------\n\n保留的正文\n')
})

it('adds a root child to a note with front matter and no existing Markdown title', () => {
  const source = '---\ntitle: 课程\n---\n\n导语'
  const { document, sections } = load(source)
  const result = editMindmapSource(document, sections, { kind: 'add', path: '0', name: '正课' })
  expect(result.source).toBe('---\ntitle: 课程\n---\n# 课程\n\n\n导语\n\n## 正课\n')
  expect(markdownToTree(result.source, '课程')?.children.map(node => node.label)).toContain('正课')
})
