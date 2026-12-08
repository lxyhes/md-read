import { codeFolding, foldEffect, foldedRanges, syntaxTree, unfoldEffect } from '@codemirror/language'
import { Decoration, EditorView, ViewPlugin, WidgetType, type ViewUpdate } from '@codemirror/view'
import type { Range } from '@codemirror/state'

type FoldRange = { from: number; to: number }

class CodeFoldButton extends WidgetType {
  constructor(readonly range: FoldRange) { super() }

  eq(other: CodeFoldButton) {
    return this.range.from === other.range.from && this.range.to === other.range.to
  }

  toDOM(view: EditorView) {
    const button = view.dom.ownerDocument.createElement('button')
    button.type = 'button'
    button.className = 'cm-code-fold-control'
    button.textContent = '折叠代码块'
    button.setAttribute('aria-expanded', 'true')
    button.addEventListener('mousedown', event => event.preventDefault())
    button.addEventListener('click', () => {
      const { from, to } = this.range
      const { head } = view.state.selection.main
      view.dispatch({
        effects: foldEffect.of(this.range),
        selection: head > from && head < to ? { anchor: from } : undefined,
        userEvent: 'select.fold',
      })
      view.focus()
    })
    return button
  }
}

function codeFoldControls(view: EditorView) {
  const { state, viewport } = view
  const controls: Range<Decoration>[] = []
  syntaxTree(state).iterate({
    ...viewport,
    enter(node) {
      if (node.name !== 'FencedCode') return
      const opening = state.doc.lineAt(node.from)
      if (opening.number === state.doc.lines) return false
      // Keep the first line visible in rich mode, where the opening fence is hidden.
      const first = state.doc.line(opening.number + 1)
      if (first.to < viewport.from || first.to > viewport.to) return false
      const [, closing] = node.node.getChildren('CodeMark')
      const last = closing ? state.doc.line(state.doc.lineAt(closing.from).number - 1).to : node.to
      if (last <= first.to) return false
      let folded = false
      foldedRanges(state).between(first.to, first.to, (from) => { if (from === first.to) folded = true })
      if (!folded) {
        const widget = new CodeFoldButton({ from: first.to, to: last })
        controls.push(Decoration.widget({ widget, side: 1 }).range(first.to))
      }
      return false
    },
  })
  return Decoration.set(controls, true)
}

export const editorCodeFolding = [
  codeFolding({
    placeholderDOM(view, unfold) {
      const button = view.dom.ownerDocument.createElement('button')
      button.type = 'button'
      button.className = 'cm-code-fold-placeholder'
      button.textContent = '展开代码块'
      button.setAttribute('aria-expanded', 'false')
      button.addEventListener('mousedown', event => event.preventDefault())
      button.addEventListener('click', event => {
        const position = view.posAtDOM(button)
        let range: FoldRange | undefined
        foldedRanges(view.state).between(position, position, (from, to) => { range = { from, to } })
        if (!range) {
          unfold(event)
          return
        }
        event.preventDefault()
        // Expanding a block that filled the document can otherwise anchor the view at the bottom.
        view.dispatch({
          selection: { anchor: range.from },
          effects: [unfoldEffect.of(range), EditorView.scrollIntoView(range.from, { y: 'nearest' })],
          userEvent: 'select.fold',
        })
        view.focus()
      })
      return button
    },
  }),
  ViewPlugin.fromClass(class {
    decorations
    constructor(view: EditorView) { this.decorations = codeFoldControls(view) }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged || syntaxTree(update.startState) !== syntaxTree(update.state)
        || foldedRanges(update.startState) !== foldedRanges(update.state)) this.decorations = codeFoldControls(update.view)
    }
  }, { decorations: plugin => plugin.decorations }),
]
