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

export type MdastNode = {
  type: string
  value?: string
  depth?: number
  ordered?: boolean
  start?: number | null
  checked?: boolean | null
  align?: ('left' | 'center' | 'right' | null)[]
  lang?: string | null
  url?: string
  title?: string | null
  alt?: string | null
  caption?: MdastNode[]
  identifier?: string
  label?: string | null
  children?: MdastNode[]
  position?: { start?: { offset?: number; line?: number }; end?: { offset?: number; line?: number } }
}

export type RenderContext = {
  footnotes: Map<string, MdastNode>
  footnoteOrder: string[]
  footnoteReferences: Map<string, number>
  headings: Array<{ id: string; text: string; depth: number }>
  headingIndex: number
}

export function createRenderContext(footnotes = new Map<string, MdastNode>(), headings: RenderContext['headings'] = []): RenderContext {
  return { footnotes, footnoteOrder: [], footnoteReferences: new Map(), headings, headingIndex: 0 }
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character)
}

export function safeUrl(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  const normalized = trimmed.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').toLowerCase()
  const scheme = normalized.match(/^([a-z][a-z\d+.-]*):/)?.[1]
  if (scheme && !['http', 'https', 'mailto', 'tel', 'blob', 'asset'].includes(scheme)) return ''
  if (!scheme && /^[a-z]:[\\/]/i.test(trimmed)) return ''
  return escapeHtml(trimmed)
}

export function safeImageUrl(value: string): string {
  const normalized = value.trim().toLowerCase()
  if (!normalized.startsWith('data:')) return safeUrl(value)
  if (!/^data:image\/(?:png|jpe?g|gif|webp|avif|bmp);base64,[a-z\d+/=\s]+$/i.test(value.trim())) return ''
  return escapeHtml(value)
}

export function isQuarkImageUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && /^img-view(?:-[a-z0-9-]+)?\.drive\.quark\.cn$/i.test(url.hostname)
  } catch { return false }
}

export function safeMediaUrl(value: string): string {
  if (!value.trim().toLowerCase().startsWith('data:')) return safeUrl(value)
  return /^data:(?:video\/(?:mp4|webm|ogg)|text\/vtt);base64,[a-z\d+/=\s]+$/i.test(value.trim()) ? escapeHtml(value) : ''
}

export function nodeText(node: MdastNode): string {
  if (typeof node.value === 'string') return node.value
  if (typeof node.alt === 'string') return node.alt
  return (node.children ?? []).map(nodeText).join('')
}

export function resolveMarkdownReferences(tree: MdastNode) {
  const definitions = new Map<string, MdastNode>()
  const identifier = (node: MdastNode) => (node.identifier ?? node.label ?? '').replace(/\s+/g, ' ').toLowerCase()
  const collect = (node: MdastNode) => {
    if (node.type === 'definition' && !definitions.has(identifier(node))) definitions.set(identifier(node), node)
    node.children?.forEach(collect)
  }
  collect(tree)
  const resolve = (node: MdastNode) => {
    if (node.type === 'imageReference' || node.type === 'linkReference') {
      const definition = definitions.get(identifier(node))
      if (definition) Object.assign(node, { type: node.type === 'imageReference' ? 'image' : 'link', url: definition.url, title: definition.title })
    }
    if (node.children) { node.children = node.children.filter(child => child.type !== 'definition'); node.children.forEach(resolve) }
  }
  resolve(tree)
  return tree
}

export type MarkdownUrlResolver = (url: string) => string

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
