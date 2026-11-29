export function serializeDiagramSvg(svg: SVGSVGElement, scale = 1) {
  const [, , viewBoxWidth, viewBoxHeight] = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  const width = Math.ceil(Math.max(1, viewBoxWidth || svg.clientWidth) * scale)
  const height = Math.ceil(Math.max(1, viewBoxHeight || svg.clientHeight) * scale)
  const copy = svg.cloneNode(true) as SVGSVGElement
  copy.querySelector('.mermaid-flow-dot')?.remove()
  copy.style.removeProperty('max-width')
  copy.style.removeProperty('max-height')
  copy.style.removeProperty('width')
  copy.style.removeProperty('height')
  copy.setAttribute('width', String(width))
  copy.setAttribute('height', String(height))
  return { markup: new XMLSerializer().serializeToString(copy), width, height }
}

export async function createDiagramPng(svg: SVGSVGElement, background?: string): Promise<Blob> {
  const { markup, width, height } = serializeDiagramSvg(svg, 2)
  if (width > 16384 || height > 16384 || width * height > 32000000) {
    throw new Error('图表超出高清 PNG 的尺寸上限，请导出 SVG 或分段导出')
  }
  const image = new Image()
  // A data URL lets Chromium rasterize self-contained SVG with HTML labels.
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('当前系统无法创建图表画布，请导出 SVG')
  if (background) {
    context.fillStyle = background
    context.fillRect(0, 0, width, height)
  }
  context.drawImage(image, 0, 0)
  return new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('PNG 编码失败，请导出 SVG')),
    'image/png',
  ))
}
