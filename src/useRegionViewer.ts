import { computed, nextTick, ref, watch } from 'vue'
import { invoke, isTauri as isTauriRuntime } from '@tauri-apps/api/core'
import { isMermaidFlowchart } from './flowchart'
import { createDiagramPng, serializeDiagramSvg } from './diagramImage'
import { asciiDiagramToMermaid, asciiTreeToTree } from './asciiDiagram'
import type { ReaderRegion, ViewerType } from './types'

export function useRegionViewer(notify: (message: string) => void) {
  const viewer = ref<{ type: ViewerType; region: ReaderRegion } | null>(null)
  const viewerTab = ref<'preview' | 'source' | 'data'>('preview')
  const viewerFlowPlaying = ref(false)
  const viewerHasFlowchart = computed(() => viewer.value?.type === 'mermaid'
    && isMermaidFlowchart(String(viewer.value.region.metadata?.code ?? viewer.value.region.textContent)))
  const viewerFullscreen = ref(false)
  const viewerZoom = ref(1)
  const viewerPan = ref({ x: 0, y: 0 })
  const viewerImageNaturalSize = ref({ width: 0, height: 0 })
  const viewerImageFailed = ref(false)
  const viewerDragging = ref(false)
  const viewerStage = ref<HTMLElement | null>(null)
  let viewerPointer = { x: 0, y: 0 }
  const activeViewerTree = computed(() => viewer.value?.type === 'tree' ? viewer.value.region.asciiTree : null)
  const viewerCanZoom = computed(() => (viewer.value?.type === 'mermaid' || viewer.value?.type === 'image') && viewerTab.value === 'preview')
  const viewerCanPan = computed(() => viewerCanZoom.value)
  const viewerMinZoom = computed(() => viewer.value?.type === 'image' ? .01 : .1)
  const viewerStageStyle = computed<Record<string, string>>(() => ({
    '--viewer-zoom': String(viewerZoom.value),
    '--viewer-pan-x': `${viewerPan.value.x}px`,
    '--viewer-pan-y': `${viewerPan.value.y}px`,
  }))
  const viewerImageStyle = computed<Record<string, string>>((): Record<string, string> => {
    const { width, height } = viewerImageNaturalSize.value
    if (!width || !height) return {}
    return {
      width: `${width * viewerZoom.value}px`,
      height: `${height * viewerZoom.value}px`,
    }
  })
  type ImageFit = 'auto' | 'width' | 'whole' | 'native'
  let imageFit: ImageFit | null = null
  const nativeScale = () => 1 / Math.max(1, window.devicePixelRatio || 1)
  watch(viewerStage, (stage, _, onCleanup) => {
    if (!stage || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (imageFit && imageFit !== 'native' && viewer.value?.type === 'image') fitViewerImage(imageFit)
    })
    observer.observe(stage)
    onCleanup(() => observer.disconnect())
  })
  function setViewerZoom(value: number, point?: { x: number; y: number }) {
    const zoom = Math.min(3, Math.max(viewerMinZoom.value, Number(value.toFixed(2))))
    if (zoom === viewerZoom.value) return
    imageFit = null
    viewerZoom.value = zoom
    const stage = viewerStage.value
    const image = stage?.querySelector('.image-viewer img')
    if (stage && image && viewerImageNaturalSize.value.width) {
      const viewport = stage.getBoundingClientRect()
      const x = point?.x ?? viewport.left + viewport.width / 2
      const y = point?.y ?? viewport.top + viewport.height / 2
      const before = image.getBoundingClientRect()
      if (before.width && before.height) {
        const imageX = (x - before.left) / before.width
        const imageY = (y - before.top) / before.height
        requestAnimationFrame(() => {
          if (!image.isConnected || viewerZoom.value !== zoom) return
          const after = image.getBoundingClientRect()
          stage.scrollLeft += after.left + imageX * after.width - x
          stage.scrollTop += after.top + imageY * after.height - y
        })
      }
    }
  }
  function resetViewerView(zoom = 1) {
    imageFit = null
    viewerZoom.value = zoom
    viewerPan.value = { x: 0, y: 0 }
    const stage = viewerStage.value
    if (stage) void nextTick(() => { stage.scrollLeft = 0; stage.scrollTop = 0 })
  }
  function openViewer(region: ReaderRegion, playFlow = false) {
    const language = String(region.metadata?.language ?? 'text')
    const asciiDiagramCandidate = region.type === 'code' && /^(?:text|plaintext|markdown|md)$/i.test(language)
    const generatedTree = region.asciiTree ?? (asciiDiagramCandidate ? asciiTreeToTree(region.textContent) : null)
    const generatedDiagram = !generatedTree && asciiDiagramCandidate ? asciiDiagramToMermaid(region.textContent) : null
    if (generatedTree) {
      viewer.value = {
        type: 'tree',
        region: { ...region, asciiTree: generatedTree, metadata: { ...(region.metadata ?? {}), sourceCode: region.textContent, autoTree: true } },
      }
    } else if (generatedDiagram) {
      viewer.value = {
        type: 'mermaid',
        region: { ...region, metadata: { ...(region.metadata ?? {}), code: generatedDiagram, sourceCode: region.textContent, autoDiagram: true } },
      }
    } else {
      viewer.value = { type: region.type === 'code' ? 'code' : region.type === 'image' ? 'image' : region.type === 'table' ? 'table' : 'mermaid', region }
    }
    viewerImageNaturalSize.value = { width: 0, height: 0 }
    viewerImageFailed.value = false
    viewerFlowPlaying.value = playFlow
    resetViewerView(); viewerTab.value = 'preview'; viewerFullscreen.value = false
    if (viewer.value.type === 'mermaid') void nextTick(() => requestAnimationFrame(fitViewer))
  }
  function closeViewer() { viewer.value = null; viewerDragging.value = false; viewerImageNaturalSize.value = { width: 0, height: 0 }; resetViewerView(); viewerFullscreen.value = false }
  function viewerKind(type: ViewerType) {
    return type === 'mermaid' ? '图表' : type === 'tree' ? '目录树' : type === 'image' ? '图片' : type === 'code' ? '代码' : '表格'
  }
  function viewerTitle(type: ViewerType, region: ReaderRegion) {
    if (type === 'image') return region.textContent || '原图预览'
    if (type === 'code') return String(region.metadata?.language ?? 'text').toUpperCase()
    if (type === 'tree') return '目录树'
    if (type === 'table') return '数据表'
    return region.metadata?.autoDiagram ? '自动流程图' : 'Mermaid 图表'
  }
  function viewerSubtitle(type: ViewerType, region: ReaderRegion) {
    if (type === 'image') {
      const { width, height } = viewerImageNaturalSize.value
      return width && height ? `${width} × ${height} 像素${viewerZoom.value === nativeScale() ? ' · 原始像素 1:1' : ''}` : ''
    }
    if (type === 'code') return `${region.textContent.split(/\r?\n/).length} 行 · 可复制代码`
    if (type === 'tree') return '从文本树自动生成 · 支持展开与折叠'
    if (type === 'table') return '完整表格 · 支持横向滚动'
    return region.metadata?.autoDiagram ? '从文本框图自动生成 · 可缩放画布 · 支持导出' : '可缩放画布 · 支持源码与结构查看'
  }
  function fitViewer() {
    if (!viewerCanPan.value) return
    viewerPan.value = { x: 0, y: 0 }
    requestAnimationFrame(() => {
      const stage = viewerStage.value
      const diagram = stage?.querySelector<HTMLElement>('.mermaid-block')
      if (!stage || !diagram) return
      const availableWidth = Math.max(stage.clientWidth - 80, 160)
      const availableHeight = Math.max(stage.clientHeight - 80, 160)
      const naturalWidth = Math.max(diagram.scrollWidth, 1)
      const naturalHeight = Math.max(diagram.scrollHeight, 1)
      setViewerZoom(Math.min(3, Math.max(.1, Math.min(availableWidth / naturalWidth, availableHeight / naturalHeight))))
    })
  }
  function fitViewerImage(mode: ImageFit) {
    const stage = viewerStage.value
    const { width, height } = viewerImageNaturalSize.value
    if (!stage || !width || !height) return
    const style = getComputedStyle(stage)
    const widthScale = (stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) / width
    const heightScale = (stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)) / height
    // Keep fractional scales exact so a source pixel can map to one device pixel.
    const native = nativeScale()
    const scale = mode === 'native' ? native
      : mode === 'width' ? widthScale
      : mode === 'whole' ? Math.min(1, widthScale, heightScale)
      : Math.min(native, widthScale, height >= 2 * width ? Infinity : heightScale)
    const fittedScale = mode === 'whole' ? Math.floor(scale * 100) / 100 : scale
    resetViewerView(Math.max(.01, Math.min(3, fittedScale)))
    imageFit = mode
  }
  function onViewerImageLoad(event: Event) {
    const { naturalWidth: width, naturalHeight: height } = event.target as HTMLImageElement
    viewerImageNaturalSize.value = { width, height }
    fitViewerImage('auto')
  }
  function toggleViewerFullscreen() {
    viewerFullscreen.value = !viewerFullscreen.value
    if (viewer.value?.type === 'mermaid') void nextTick(() => requestAnimationFrame(fitViewer))
  }
  function mermaidSource() {
    return viewer.value?.type === 'mermaid' ? String(viewer.value.region.metadata?.sourceCode ?? viewer.value.region.metadata?.code ?? viewer.value.region.textContent) : ''
  }
  async function copyViewerSource() {
    const source = mermaidSource()
    if (!source) return
    try {
      await navigator.clipboard.writeText(source)
      notify('Mermaid 源码已复制')
    } catch {
      notify('复制失败，请检查剪贴板权限')
    }
  }
  function cleanSvgForClipboard(svg: SVGSVGElement) {
    const copy = svg.cloneNode(true) as SVGSVGElement
    copy.querySelector('.mermaid-flow-dot')?.remove()
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    const cleanElement = (element: Element) => {
      if (['script', 'foreignobject'].includes(element.localName.toLowerCase())) {
        element.remove()
        return
      }
      for (const attribute of [...element.attributes]) {
        const name = attribute.name.toLowerCase()
        if (name.startsWith('on') || ((name === 'href' || name === 'xlink:href') && /^\s*javascript:/i.test(attribute.value))) element.removeAttribute(attribute.name)
      }
    }
    cleanElement(copy)
    copy.querySelectorAll('*').forEach(cleanElement)
    return copy.outerHTML
  }
  async function copyViewerHtml() {
    const svg = viewerStage.value?.querySelector<SVGSVGElement>('svg')
    if (!svg) {
      notify('请先等待图表渲染完成')
      return
    }
    const html = cleanSvgForClipboard(svg)
    try {
      if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([mermaidSource()], { type: 'text/plain' }),
        })])
      } else {
        await navigator.clipboard.writeText(html)
      }
      notify('图表 HTML 已复制')
    } catch {
      notify('复制失败，请检查剪贴板权限')
    }
  }
  function downloadBlob(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }
  function onViewerWheel(event: WheelEvent) {
    if (!viewerCanPan.value || event.deltaY === 0) return
    event.preventDefault()
    const step = Math.max(.01, Math.floor(viewerZoom.value * 10) / 100)
    setViewerZoom(viewerZoom.value + (event.deltaY < 0 ? step : -step), { x: event.clientX, y: event.clientY })
  }
  function onViewerPointerDown(event: PointerEvent) {
    if (!viewerCanPan.value || event.button !== 0) return
    // WebKit can select the image during a double-click or pan.
    if (viewer.value?.type === 'image') event.preventDefault()
    viewerDragging.value = true
    viewerPointer = { x: event.clientX, y: event.clientY }
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  }
  function onViewerPointerMove(event: PointerEvent) {
    if (!viewerDragging.value) return
    const dx = event.clientX - viewerPointer.x
    const dy = event.clientY - viewerPointer.y
    if (viewer.value?.type === 'image' && viewerStage.value) {
      viewerStage.value.scrollLeft -= dx
      viewerStage.value.scrollTop -= dy
    } else viewerPan.value = { x: viewerPan.value.x + dx, y: viewerPan.value.y + dy }
    viewerPointer = { x: event.clientX, y: event.clientY }
  }
  function onViewerPointerUp(event: PointerEvent) {
    if (!viewerDragging.value) return
    viewerDragging.value = false
    const stage = event.currentTarget as HTMLElement
    if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId)
  }
  function onViewerDoubleClick(event: MouseEvent) {
    if (!viewerCanPan.value) return
    if (viewer.value?.type !== 'image') return resetViewerView()
    const native = nativeScale()
    if (viewerZoom.value === native) {
      setViewerZoom(native === 1 ? 2 : 1, { x: event.clientX, y: event.clientY })
    } else {
      fitViewerImage('native')
    }
  }
  async function exportViewer(format: 'svg' | 'png' = 'svg') {
    const current = viewer.value
    if (!current) return
    if (current.type !== 'mermaid') {
      downloadBlob(new Blob([current.region.textContent], { type: 'text/plain' }), `moyue-${current.region.type}.txt`)
      notify('内容已导出')
      return
    }
    const svg = viewerStage.value?.querySelector<SVGSVGElement>('.mermaid-svg svg')
    if (!svg) { notify('请先打开图表预览并等待渲染完成'); return }
    try {
      if (format === 'png') {
        const shell = document.querySelector<HTMLElement>('.app-shell')
        const background = getComputedStyle(shell ?? document.documentElement).getPropertyValue('--surface').trim() || '#ffffff'
        downloadBlob(await createDiagramPng(svg, background), 'moyue-mermaid.png')
      } else {
        const { markup } = serializeDiagramSvg(svg)
        downloadBlob(new Blob([markup], { type: 'image/svg+xml' }), 'moyue-mermaid.svg')
      }
      notify(`${format.toUpperCase()} 已导出`)
    } catch (error) {
      notify(error instanceof Error ? error.message : '图表导出失败，请导出 SVG')
    }
  }

  async function copyRegionAsImage(region: ReaderRegion) {
    const root = viewer.value?.type === 'mermaid' && viewer.value.region === region
      ? viewerStage.value
      : document.querySelector<HTMLElement>(`[data-region-id="${region.id}"]`)
    const diagram = root?.querySelector<SVGSVGElement>('.mermaid-svg svg')
    const math = root?.querySelector<HTMLElement>('.math-block')
    if (!diagram && !math) { notify('当前内容还没有可复制的图像'); return }
    try {
      const blob = diagram ? await createDiagramPng(diagram, '#fff') : await copyableMathPng(math!)
      if (isTauriRuntime()) {
        await invoke('write_clipboard_snapshot', { kind: 'image', text: null, bytes: [...new Uint8Array(await blob.arrayBuffer())] })
      } else {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      }
      notify('已复制为图片')
    } catch (error) {
      notify(error instanceof Error ? error.message : '复制图片失败，请检查剪贴板权限')
    }
  }

  async function copyableMathPng(math: HTMLElement) {
    const svg = math.querySelector('svg')
    const target = svg ?? math
    const bounds = target.getBoundingClientRect()
    const width = Math.max(1, Math.ceil(bounds.width))
    const height = Math.max(1, Math.ceil(bounds.height))
    const markup = svg
      ? new XMLSerializer().serializeToString(svg)
      : `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="box-sizing:border-box;width:100%;height:100%;padding:12px;background:white;color:#17211f;font-size:18px">${target.innerHTML}</div></foreignObject></svg>`
    const image = new Image()
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = width * 2
    canvas.height = height * 2
    const context = canvas.getContext('2d')
    if (!context) throw new Error('复制图片失败')
    context.scale(2, 2)
    context.fillStyle = '#fff'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, 0, 0, width, height)
    return new Promise<Blob>((resolve, reject) => canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error('复制图片失败')),
      'image/png',
    ))
  }

  return {
    viewer, viewerTab, viewerFlowPlaying, viewerHasFlowchart, viewerFullscreen,
    viewerZoom, viewerImageNaturalSize, viewerImageFailed, viewerDragging, viewerStage,
    activeViewerTree, viewerCanZoom, viewerCanPan, viewerMinZoom, viewerStageStyle,
    viewerImageStyle, setViewerZoom, resetViewerView, openViewer, closeViewer,
    viewerKind, viewerTitle, viewerSubtitle, fitViewer, fitViewerImage,
    onViewerImageLoad, toggleViewerFullscreen, mermaidSource, copyViewerSource, copyViewerHtml,
    onViewerWheel, onViewerPointerDown, onViewerPointerMove, onViewerPointerUp, onViewerDoubleClick,
    exportViewer, copyRegionAsImage,
  }
}
