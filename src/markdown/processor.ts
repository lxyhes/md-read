import { unified, type Plugin } from 'unified'
import remarkFrontmatter from 'remark-frontmatter'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import type { Code, Tokenizer } from 'micromark-util-types'
import type { MdastNode } from './shared'

declare module 'micromark-util-types' {
  interface TokenTypeMap { obsidianImage: 'obsidianImage' }
}

const imagePath = /^(?![a-z][a-z\d+.-]*:|[\\/]{2})[^|]+\.(?:avif|bmp|gif|jiff?|jfif|jpe?g|png|svg|webp)$/i
const leftBracket = '['.charCodeAt(0)
const rightBracket = ']'.charCodeAt(0)
const openParen = '('.charCodeAt(0)
const imageMarker = '!'.charCodeAt(0)

const tokenizeObsidianImage: Tokenizer = function (effects, ok, nok) {
  const context = this
  let brackets = 0
  return start

  function start(code: Code) {
    effects.enter('obsidianImage')
    effects.consume(code)
    return open
  }

  function open(code: Code) {
    if (code !== leftBracket) return nok(code)
    effects.consume(code)
    return ++brackets === 2 ? target : open
  }

  function target(code: Code) {
    if (code === null || code < 0 || code === leftBracket) return nok(code)
    effects.consume(code)
    return code === rightBracket ? close : target
  }

  function close(code: Code) {
    if (code !== rightBracket) return nok(code)
    effects.consume(code)
    const token = effects.exit('obsidianImage')
    const path = context.sliceSerialize(token).slice(3, -2).trim()
    return imagePath.test(path) ? end : nok
  }

  function end(code: Code) {
    // Standard inline and reference images can have brackets in their alt text.
    return code === openParen || code === leftBracket ? nok(code) : ok(code)
  }
}

const remarkObsidianImages: Plugin = function () {
  const data = this.data()
  const syntax = data.micromarkExtensions ??= []
  const nodes = data.fromMarkdownExtensions ??= []
  syntax.push({ text: { [imageMarker]: { tokenize: tokenizeObsidianImage } } })
  nodes.push({
    enter: {
      obsidianImage(token) {
        const path = this.sliceSerialize(token).slice(3, -2).trim()
        const url = path.replace(/[%#?]/g, encodeURIComponent)
        this.enter({ type: 'image', url, alt: path.split(/[\\/]/).pop() }, token)
      },
    },
    exit: { obsidianImage(token) { this.exit(token) } },
  })
}

export const markdownProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm, { singleTilde: false })
  .use(remarkFrontmatter, ['yaml', 'toml'])
  .use(remarkMath)
  .use(remarkObsidianImages)

export function markdownTableLineIndexes(source: string): Set<number> {
  const lines = new Set<number>()
  if (!source.includes('|') || !/(?:^|[|> \t]):?-+:?[ \t]*(?:\||$)/m.test(source)) return lines

  const visit = (node: MdastNode) => {
    if (node.type === 'table') {
      const start = node.position?.start?.line
      const end = node.position?.end?.line
      if (start !== undefined && end !== undefined) {
        for (let line = start - 1; line < end; line += 1) lines.add(line)
      }
      return
    }
    node.children?.forEach(visit)
  }
  visit(markdownProcessor.parse(source) as unknown as MdastNode)
  return lines
}
