import { describe, expect, it } from 'vitest'
import { markdownLanguage } from '@codemirror/lang-markdown'
import { codeIndentInsertion, indentSelection, isFenceBacktickInput, isTopLevelParagraph, preserveLineEndings, selectedLineRange, removeSelectedLines, setHeadingLines, setOrderedListLines, toggleHeadingLines, toggleInlineMarkup, toggleLineFormat } from './editorInput'

describe('line format actions', () => {
  it.each([
    ['unordered', ['- ', '- ', '- ']],
    ['ordered', ['1. ', '2. ', '3. ']],
    ['task', ['- [ ] ', '- [ ] ', '- [ ] ']],
    ['quote', ['> ', '> ', '> ']],
  ] as const)('%s keeps blank lines empty and toggles off without touching the next line', (format, [one, two, three]) => {
    const source = '第一年\n\n第二年\n  \n第三年\n下一段'
    const end = source.indexOf('下一段')
    const applied = toggleLineFormat(source, 0, end, format)
    expect(applied.value).toBe(`${one}第一年\n\n${two}第二年\n  \n${three}第三年\n下一段`)
    expect(toggleLineFormat(applied.value, applied.start, applied.end, format).value).toBe(source)
    expect(toggleLineFormat('  \n  ', 1, 4, format)).toEqual({ value: '  \n  ', start: 1, end: 4 })
  })

  it('removes existing empty bullet items when toggling off', () => {
    const source = '+ 第一项\n- \n  * 子项'
    expect(toggleLineFormat(source, 0, source.length, 'unordered').value).toBe('第一项\n\n  子项')
  })

  it('converts mixed lines without duplicating markers or dropping indentation', () => {
    const source = '- first\n  2. nested\n- [x] task\nplain'
    expect(toggleLineFormat(source, 0, source.length, 'unordered').value).toBe('- first\n  - nested\n- task\n- plain')
  })

  it.each([
    ['unordered', '- '], ['ordered', '1. '], ['task', '- [ ] '], ['quote', '> '],
  ] as const)('lets the caret start or cancel an empty %s line', (format, marker) => {
    expect(toggleLineFormat('', 0, 0, format)).toEqual({ value: marker, start: marker.length, end: marker.length })
    expect(toggleLineFormat(marker, marker.length, marker.length, format)).toEqual({ value: '', start: 0, end: 0 })
  })

  it('keeps checked tasks checked when converting adjacent text into tasks', () => {
    const source = '- [x] done\nplain\n- [ ] \n  - nested'
    const applied = toggleLineFormat(source, 0, source.length, 'task')
    expect(applied.value).toBe('- [x] done\n- [ ] plain\n\n  - [ ] nested')
    expect(toggleLineFormat(applied.value, applied.start, applied.end, 'task').value).toBe('done\nplain\n\n  nested')
  })

  it('removes ordered markers without losing numbered text or indentation', () => {
    const source = '22) 第一项 22.\r\n   1. 子项\r\n- \r\n23) 第二项'
    expect(toggleLineFormat(source, 0, source.length, 'ordered').value).toBe('第一项 22.\r\n   子项\r\n\r\n第二项')
  })

  it('does not double a quote in a mixed selection and removes one level', () => {
    const source = '> quoted\n\nplain\n  >> nested'
    const applied = toggleLineFormat(source, 0, source.length, 'quote')
    expect(applied.value).toBe('> quoted\n\n> plain\n  >> nested')
    expect(toggleLineFormat(applied.value, applied.start, applied.end, 'quote').value).toBe('quoted\n\nplain\n  > nested')
  })
})

describe('ordered list menu action', () => {
  it('toggles inline formatting on and off while preserving the selection', () => {
    const source = '普通文本'
    const applied = toggleInlineMarkup(source, 0, source.length, '**', '**', '粗体')
    expect(applied.value).toBe('**普通文本**')
    expect(toggleInlineMarkup(applied.value, applied.start, applied.end, '**', '**', '粗体')).toEqual({ value: source, start: 0, end: source.length })
  })

  it('removes formatting when the selection includes its markers', () => {
    expect(toggleInlineMarkup('**文本**', 0, 6, '**', '**', '粗体')).toEqual({ value: '文本', start: 0, end: 2 })
  })

  it('numbers all selected items consecutively and keeps blank lines empty', () => {
    const lines = Array.from({ length: 15 }, (_, index) => `条目${index + 1}`)
    const source = lines.join('\n\n')
    const result = setOrderedListLines(source, 0, source.length)
    expect(result.value).toBe(lines.map((line, index) => `${index + 1}. ${line}`).join('\n\n'))
    expect(result.value.slice(result.start, result.end)).toBe(result.value)
  })

  it('renumbers repeated markers without duplicating list or task markers', () => {
    const source = '1. 第一项\n1. 第二项\n1. \n- [x] 第三项\n- 1. 第四项'
    expect(setOrderedListLines(source, 0, source.length).value).toBe('1. 第一项\n2. 第二项\n\n3. 第三项\n4. 第四项')
  })

  it('preserves a selected continuation starting at 22', () => {
    const source = '22. 第一项\n23. 第二项\n24. 第三项'
    expect(setOrderedListLines(source, 0, source.length).value).toBe(source)
  })

  it('does not modify the next line when selection ends at its start', () => {
    const source = '第一项\n第二项\n保持原样'
    const end = source.indexOf('保持原样')
    const result = setOrderedListLines(source, 0, end)
    expect(result.value).toBe('1. 第一项\n2. 第二项\n保持原样')
    expect(result.value.slice(result.start, result.end)).toBe('1. 第一项\n2. 第二项')
  })

  it('keeps nested numbering independent and restarts it under a new parent', () => {
    const source = '- 第一组\n  - 子项甲\n  - 子项乙\n- 第二组\n  - 子项丙'
    const result = setOrderedListLines(source, 0, source.length)
    expect(result.value).toBe('1. 第一组\n   1. 子项甲\n   2. 子项乙\n2. 第二组\n   1. 子项丙')
    const outer = markdownLanguage.parser.parse(result.value).topNode.getChild('OrderedList')
    expect(outer?.getChildren('ListItem')).toHaveLength(2)
    expect(outer?.getChildren('ListItem')[0].getChild('OrderedList')?.getChildren('ListItem')).toHaveLength(2)
  })

  it('inserts one marker on an empty line and preserves the caret in text', () => {
    expect(setOrderedListLines('', 0, 0)).toEqual({ value: '1. ', start: 3, end: 3 })
    expect(setOrderedListLines('内容', 1, 1)).toEqual({ value: '1. 内容', start: 4, end: 4 })
  })
})

it('changes heading levels without stacking Markdown markers', () => {
  expect(setHeadingLines('# one\n## two\ntext', 0, 12, 3)).toEqual({ value: '### one\n### two\ntext', start: 0, end: 15 })
})

it('toggles the selected heading level back to paragraphs', () => {
  const heading = toggleHeadingLines('标题\n\n子标题', 0, 7, 2)
  expect(heading.value).toBe('## 标题\n\n## 子标题')
  expect(toggleHeadingLines(heading.value, heading.start, heading.end, 2)).toEqual({ value: '标题\n\n子标题', start: 0, end: 7 })
})

it('changes headings to a different level instead of removing them', () => {
  expect(toggleHeadingLines('# 标题', 0, 4, 2).value).toBe('## 标题')
})

it('removes closing heading markers and preserves hashes in the title', () => {
  const source = '## C# ##\r\n\r\n## 标题 ###'
  expect(toggleHeadingLines(source, 0, source.length, 2).value).toBe('C#\r\n\r\n标题')
  expect(toggleHeadingLines(source, 0, source.length, 3).value).toBe('### C#\r\n\r\n### 标题')
})

describe('paragraph editing', () => {
  it('recognizes plain paragraphs and inline formatting', () => {
    const tree = markdownLanguage.parser.parse('hello **world**')
    expect(isTopLevelParagraph(tree, 0, 0)).toBe(true)
    expect(isTopLevelParagraph(tree, 9, 11)).toBe(true)
    expect(isTopLevelParagraph(tree, 15, 15)).toBe(true)
  })
  it('leaves structured blocks and cross-paragraph selections alone', () => {
    for (const source of ['- item', '> quote', '# heading', '```\ncode\n```']) {
      expect(isTopLevelParagraph(markdownLanguage.parser.parse(source), 3, 3)).toBe(false)
    }
    expect(isTopLevelParagraph(markdownLanguage.parser.parse('one\n\ntwo'), 1, 7)).toBe(false)
  })
})

describe('line selection and deletion', () => {
  it('selects an empty first line without skipping it', () => {
    expect(selectedLineRange('\nnext', 0, 0)).toEqual({ start: 0, end: 0 })
    expect(removeSelectedLines('\nnext', 0, 0)).toEqual({ value: 'next', start: 0, end: 0 })
  })
  it('excludes a line at the selection endpoint', () => {
    expect(removeSelectedLines('one\ntwo\nthree', 0, 4)).toEqual({ value: 'two\nthree', start: 0, end: 0 })
  })
  it('removes the preceding newline when deleting the last line', () => {
    expect(removeSelectedLines('one\ntwo', 5, 5)).toEqual({ value: 'one', start: 3, end: 3 })
  })
  it('deletes the only line and handles an empty document', () => {
    expect(removeSelectedLines('one', 1, 1)).toEqual({ value: '', start: 0, end: 0 })
    expect(removeSelectedLines('', 0, 0)).toEqual({ value: '', start: 0, end: 0 })
  })
})

describe('backtick fence input', () => {
  it('allows a third or subsequent backtick without inserting another pair', () => {
    expect(isFenceBacktickInput('``', 2)).toBe(true)
    expect(isFenceBacktickInput('  ```', 5)).toBe(true)
  })
  it('keeps inline pairing and closing backtick skipping', () => {
    expect(isFenceBacktickInput('text ``', 7)).toBe(false)
    expect(isFenceBacktickInput('```', 2)).toBe(false)
  })
})

describe('editor indentation', () => {
  it('does not indent the line at the exclusive selection end', () => {
    expect(indentSelection('one\ntwo\nthree', 0, 4, false)).toEqual({ value: '  one\ntwo\nthree', start: 2, end: 6 })
  })
  it('indents every selected line and preserves the selected text', () => {
    expect(indentSelection('one\ntwo\nthree', 1, 7, false)).toEqual({ value: '  one\n  two\nthree', start: 3, end: 11 })
  })
  it('outdents tabs and spaces together', () => {
    expect(indentSelection('\tone\n  two', 0, 10, true)).toEqual({ value: 'one\ntwo', start: 0, end: 7 })
  })
  it('clamps a caret inside removed indentation', () => {
    expect(indentSelection('  one', 1, 1, true)).toEqual({ value: 'one', start: 0, end: 0 })
  })
  it('handles an empty first line at position zero', () => {
    expect(indentSelection('\none', 0, 1, false)).toEqual({ value: '  \none', start: 2, end: 3 })
  })
  it('inserts spaces at a collapsed caret', () => {
    expect(indentSelection('one', 1, 1, false)).toEqual({ value: 'o  ne', start: 3, end: 3 })
  })
})

it('keeps CRLF documents consistent after editor commands insert LF', () => {
  expect(preserveLineEndings('one\r\ntwo\nthree', 'one\r\ntwo')).toBe('one\r\ntwo\r\nthree')
  expect(preserveLineEndings('one\ntwo', 'one\ntwo')).toBe('one\ntwo')
})

function atEnd(value: string) { return codeIndentInsertion(value, value.length) }

describe('fenced code enter', () => {
  it('follows Python and YAML indentation without interpreting a colon in JSON as a block', () => {
    expect(atEnd('```py\nif ready: # comment')).toEqual({ text: '\n    ', caret: 5 })
    expect(atEnd('```yml\nconfig:')).toEqual({ text: '\n  ', caret: 3 })
    expect(atEnd('```json\n  "key":')).toEqual({ text: '\n  ', caret: 3 })
  })
  it('retains indentation and adds a level after an opening brace', () => {
    expect(atEnd('```js\n  if (ok) {')).toEqual({ text: '\n    ', caret: 5 })
  })
  it('retains tab indentation style', () => {
    expect(atEnd('```js\n\tif (ok) {')).toEqual({ text: '\n\t\t', caret: 3 })
  })
  it('splits paired braces and places the caret on the inner line', () => {
    const value = '```js\n  {}'
    expect(codeIndentInsertion(value, value.indexOf('}'))).toEqual({ text: '\n    \n  ', caret: 5 })
  })
  it('does not close a backtick fence with tildes', () => {
    expect(atEnd('```\n~~~\n  code')).toEqual({ text: '\n  ', caret: 3 })
  })
  it('does not close a four-backtick fence with three backticks', () => {
    expect(atEnd('````\n```\ncode')).toEqual({ text: '\n', caret: 1 })
  })
  it('does not close a fence when there is trailing content', () => {
    expect(atEnd('```\n```not-a-close\ncode')).toEqual({ text: '\n', caret: 1 })
  })
  it('stops code indentation after a valid closing fence', () => {
    expect(atEnd('~~~js\ncode\n~~~~\ntext')).toBeNull()
  })
  it('rejects a backtick in opening fence info', () => {
    expect(atEnd('```bad`info\ncode')).toBeNull()
  })
  it('does not carry blank lines into indentation', () => {
    expect(atEnd('```\n\n  code')).toEqual({ text: '\n  ', caret: 3 })
  })
  it('leaves regular prose unchanged', () => {
    expect(atEnd('paragraph {')).toBeNull()
  })
})
