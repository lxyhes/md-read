import { markdownProcessor } from './processor'
import type { MdastNode } from './shared'
import { markdownMediaDestinations } from './mediaDestinations'

export function inlineImages(source: string) {
  const images: { url: string; alt: string; from: number; to: number }[] = []
  function visit(node: MdastNode) {
    const from = node.position?.start?.offset
    const to = node.position?.end?.offset
    if (node.type === 'image' && node.url && from !== undefined && to !== undefined) {
      images.push({ url: node.url, alt: node.alt ?? '', from, to })
    }
    node.children?.forEach(visit)
  }
  visit(markdownProcessor.parse(source) as unknown as MdastNode)
  return images
}

export function editImageReferences(source: string, url: string, replacement?: string) {
  const images = inlineImages(source).filter(image => image.url === url)
  const ranges = replacement === undefined ? images : markdownMediaDestinations(source)
    .filter(dest => dest.url === url && images.some(image => dest.from >= image.from && dest.to <= image.to))
  for (const { from, to } of ranges.reverse()) {
    source = source.slice(0, from) + (replacement ?? '') + source.slice(to)
  }
  return source
}
