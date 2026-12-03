// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { liveMarkdown } from './liveMarkdown'

describe('live image previews', () => {
  it('previews the first Obsidian image at the initial caret and reveals its source on double-click', () => {
    const first = '![[Pasted image 20260713105544.png]]'
    const second = '![[Pasted image 20260713105614.png]]'
    const source = `${first}\n\n${second}`
    const view = new EditorView({ parent: document.body, state: EditorState.create({
      doc: source,
      extensions: [markdown({ base: markdownLanguage }), liveMarkdown({ resolveUrl: url => url, openLink() {}, message() {} })],
    }) })
    const images = () => [...view.dom.querySelectorAll<HTMLImageElement>('.live-preview-widget img')]
    try {
      expect(view.state.selection.main.head).toBe(0)
      expect(images().map(image => image.alt)).toEqual(['Pasted image 20260713105544.png', 'Pasted image 20260713105614.png'])
      images()[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe(first)
      expect(images().map(image => image.alt)).toEqual(['Pasted image 20260713105614.png'])
      view.dispatch({ selection: { anchor: first.length } })
      expect(images()).toHaveLength(2)
      expect(view.state.doc.toString()).toBe(source)
    } finally {
      view.destroy()
    }
  })

  it.each(['![cover](./cover.png)', '<img src="./cover.png" alt="cover" width="50%">'])('uses the resolved URL without rewriting %s', (reference) => {
    const source = `${reference}\n\ntext`
    const view = new EditorView({ parent: document.body, state: EditorState.create({
      doc: source,
      selection: { anchor: source.length },
      extensions: [markdown({ base: markdownLanguage }), liveMarkdown({ resolveUrl: () => 'blob:reader-image', openLink() {}, message() {} })],
    }) })
    const image = view.dom.querySelector('.live-preview-widget img')
    expect(image?.getAttribute('src')).toBe('blob:reader-image')
    expect(image?.getAttribute('alt')).toBe('cover')
    expect(image?.closest('[data-image-offset]')?.getAttribute('data-image-offset')).toBe('0')
    expect(view.state.doc.toString()).toBe(source)
    view.destroy()
  })
})
