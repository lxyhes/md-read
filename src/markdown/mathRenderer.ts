import { escapeHtml, registerMathRenderer } from './shared'
import { mathjax } from '@mathjax/src/js/mathjax.js'
import { liteAdaptor } from '@mathjax/src/js/adaptors/liteAdaptor.js'
import { RegisterHTMLHandler } from '@mathjax/src/js/handlers/html.js'
import { TeX } from '@mathjax/src/js/input/tex.js'
import { SVG } from '@mathjax/src/js/output/svg.js'
import { SerializedMmlVisitor } from '@mathjax/src/js/core/MmlTree/SerializedMmlVisitor.js'

function createMathRenderer() {
  const adaptor = liteAdaptor()
  RegisterHTMLHandler(adaptor)
  const document = mathjax.document('', { InputJax: new TeX(), OutputJax: new SVG({ fontCache: 'local' }) })
  return { adaptor, document }
}

let mathRenderer: ReturnType<typeof createMathRenderer> | undefined
let mathMlVisitor: SerializedMmlVisitor | undefined

export function renderMath(value: string, displayMode: boolean): string {
  try {
    const { adaptor, document } = mathRenderer ??= createMathRenderer()
    return adaptor.outerHTML(document.convert(value, { display: displayMode }))
  } catch {
    return `<code class="math-error">${escapeHtml(value)}</code>`
  }
}

export function renderMathMl(value: string, displayMode: boolean): string {
  try {
    const { document } = mathRenderer ??= createMathRenderer()
    const item = new document.options.MathItem(value, document.inputJax[0], displayMode)
    item.compile(document)
    return (mathMlVisitor ??= new SerializedMmlVisitor()).visitTree(item.root)
  } catch {
    const display = displayMode ? ' display="block"' : ''
    return `<math xmlns="http://www.w3.org/1998/Math/MathML"${display}><mtext>${escapeHtml(value)}</mtext></math>`
  }
}

// Synchronous HTML and Office exports need a complete renderer before serialization.
registerMathRenderer(renderMath)
