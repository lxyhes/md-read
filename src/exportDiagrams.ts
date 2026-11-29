import { h, render, type AppContext } from 'vue'
import MermaidBlock from './components/MermaidBlock.vue'
import { markdownProcessor } from './markdown/fragment'
import type { MdastNode } from './markdown/shared'
import { createDiagramPng } from './diagramImage'

async function diagramPng(code: string, appContext: AppContext) {
  const root = document.createElement('div')
  root.style.cssText = 'position:fixed;left:-100000px;top:0;width:1100px'
  document.body.append(root)
  let timeout: number | undefined
  try {
    await new Promise<void>((resolve, reject) => {
      timeout = window.setTimeout(() => reject(new Error('图表未能完成渲染，导出已停止，请检查 Mermaid 语法')), 15000)
      const node = h(MermaidBlock, { code, large: true, nativeLabels: true, onRendered: () => resolve() })
      node.appContext = appContext
      render(node, root)
    })
    const svg = root.querySelector('svg')
    if (!svg) throw new Error('图表没有可导出的 SVG')
    const png = await createDiagramPng(svg)
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(new Error('图表图片转换失败'))
      reader.readAsDataURL(png)
    })
  } finally {
    window.clearTimeout(timeout)
    render(null, root)
    root.remove()
  }
}

export async function prepareExportDiagrams(source: string, appContext: AppContext) {
  const diagrams: MdastNode[] = []
  const collect = (node: MdastNode) => {
    if (node.type === 'code' && node.lang?.toLowerCase() === 'mermaid') diagrams.push(node)
    node.children?.forEach(collect)
  }
  collect(markdownProcessor.parse(source) as unknown as MdastNode)
  let result = source
  // Reverse source offsets keep every other Markdown byte and nested block intact.
  for (const diagram of diagrams.reverse()) {
    const from = diagram.position?.start?.offset, to = diagram.position?.end?.offset
    if (from === undefined || to === undefined) throw new Error('无法确定图表位置，未导出不完整文件')
    const image = await diagramPng(diagram.value ?? '', appContext)
    result = result.slice(0, from) + `![Mermaid 图表](${image})` + result.slice(to)
  }
  return result
}
