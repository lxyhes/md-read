import type { InjectionKey, ShallowRef } from 'vue'
import type { Annotation, InkMark } from './types'

export type Pen = InkMark['kind']
export const inkLabels: Record<Pen, string> = {
  marker: '荧光笔', underline: '划线', wave: '波浪线', double: '双下划线',
  strike: '删除线', box: '方框', brace: '大括号', circle: '圈选',
  arrow: '箭头', star: '重点', question: '疑问', alert: '注意',
  done: '已掌握', idea: '灵感', sticky: '便利贴', margin: '页边批注'
}
export const inkPaths: Record<Pen,string> = {
  strike:'M17 6C15 2 6 3 7 8Q7 10 11 11M14 13Q19 15 16 19Q10 22 6 18M3 12H21',
  box:'M3 4L21 3.5L20.5 20L3 20.5Z',
  brace:'M9 3Q6 3 6 7T3 12Q6 12 6 17T9 21M15 3Q18 3 18 7T21 12Q18 12 18 17T15 21',
  question:'M6 8C6 1 18 1 18 8Q18 11 12 14V15M12 19V20',
  alert:'M12 3L12 14M12 19V20',
  done:'M3 12L9 18L21 5',
  idea:'M9 16C9 13 5 12 5 8A7 7 0 0 1 19 8C19 12 15 13 15 16ZM9 19H15M11 22H13',
  sticky:'M4 3H20V14L14 21H4ZM14 21V14H20M8 8H16M8 12H12',
  marker:'M5 19L9 15M7 13L16 4L21 9L12 18L7 13ZM3 21H15',
  underline:'M3 19Q11 18 21 19M6 4V10C6 17 18 17 18 10V4',
  wave:'M2 14Q4 8 7 13T12 13T17 13T22 12',
  double:'M3 10Q10 8 21 9M4 15Q11 13 20 14',
  circle:'M14 6C2 5 -1 18 10 19S27 4 11 5',
  arrow:'M3 18Q16 20 19 5M12 8L19 5L21 12',
  star:'M2 9L22 8L5 21L12 2L18 21Z',
  margin:'M4 4H20V17H10L5 21V17H4ZM8 9H16M8 12H13'
}
export const quickPens = { circle: '圈选', underline: '划线', arrow: '箭头' }
export function sameInkRange(a: Annotation, b: Annotation) {
  return !!a.ink && !!b.ink && a.documentId === b.documentId && a.regionId === b.regionId &&
    a.ink.start === b.ink.start && a.selectedText === b.selectedText
}

export function isSymbolPen(kind: Pen) {
  return ['star', 'question', 'alert', 'done', 'idea'].includes(kind)
}
export function inkGroup(kind: Pen) {
  return kind === 'arrow' || isSymbolPen(kind) || kind === 'sticky' || kind === 'margin' ? kind : 'line'
}
export interface PenStyle { color: string; weight: number; opacity: number }

export const inkColors: Record<Pen, string> = {
  strike: '#bf4941', box: '#48649b', brace: '#487c74', question: '#7955bc',
  alert: '#c04738', done: '#258566', idea: '#d28b17', sticky: '#d69b21',
  circle: '#48649b', underline: '#be5044', arrow: '#b54464', marker: '#f2bc39',
  wave: '#c85954', double: '#487c74', star: '#cc8726', margin: '#348274'
}
export const peekInk: InjectionKey<(item?: Annotation, y?: number) => void> = Symbol('peekInk')
export const editInk: InjectionKey<(item: Annotation, x: number, y: number, bounds?: DOMRect) => void> = Symbol('editInk')
export type ArrowDraft = { dx: number; dy: number }
export const arrowDraft: InjectionKey<ShallowRef<ArrowDraft | undefined>> = Symbol('arrowDraft')
export const activeInk: InjectionKey<ShallowRef<Annotation | undefined>> = Symbol('activeInk')
export const moveInk: InjectionKey<(item: Annotation, ink: InkMark, text?: string) => void> = Symbol('moveInk')

// DOM Range offsets count UTF-16 units, including text nested in emphasis and links.
export function inkSelection(region: HTMLElement, range: Range) {
  const root = region.querySelector('.region-content')
  if (!root?.contains(range.commonAncestorContainer) || region.matches('.region-code,.region-mermaid,.region-video,.region-image,.region-math')) return
  const text = range.toString()
  if (!text.trim()) return
  const prefix = document.createRange()
  prefix.selectNodeContents(root)
  prefix.setEnd(range.startContainer, range.startOffset)
  return { start: prefix.toString().length + text.length - text.trimStart().length, text: text.trim() }
}

export type InkEdge = 'start' | 'end'

export function resizeInk(item: Annotation, text: string, edge: InkEdge, offset: number) {
  const ink = item.ink
  if (!ink || inkGroup(ink.kind) !== 'line') return
  const start = edge === 'start' ? offset : ink.start
  const end = edge === 'end' ? offset : ink.start + item.selectedText.length
  if (start < 0 || end > text.length || end <= start) return
  const raw = text.slice(start,end)
  const selectedText = raw.trim()
  if (!selectedText) return
  const seed = ink.seed ?? ink.start + item.selectedText.length
  return { ...item, selectedText, ink: { ...ink, seed, start: start + raw.length - raw.trimStart().length } }
}

export function inkOffsetAtPoint(content: Element, x: number, y: number) {
  const box = content.getBoundingClientRect()
  const caret = content.ownerDocument.caretRangeFromPoint?.(
    Math.max(box.left+1, Math.min(box.right-1, x)),
    Math.max(box.top+1, Math.min(box.bottom-1, y))
  )
  if (!caret || !content.contains(caret.startContainer)) return
  const prefix = content.ownerDocument.createRange()
  prefix.selectNodeContents(content)
  prefix.setEnd(caret.startContainer, caret.startOffset)
  return prefix.toString().length
}

export function inkRange(root: Element, item: Annotation) {
  const start = item.ink?.start
  if (start == null || start < 0) return
  const end = start + item.selectedText.length
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let offset = 0
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const next = offset + (node.nodeValue?.length ?? 0)
    if (start >= offset && start < next) range.setStart(node, start - offset)
    if (end <= next) {
      range.setEnd(node, end - offset)
      return range.toString() === item.selectedText ? range : undefined
    }
    offset = next
  }
}

// Range.getClientRects also returns the entire list item box for a fully
// selected <li>. Use its text fragments to avoid spanning the whole page.
function textRects(range: Range) {
  if (range.startContainer === range.endContainer) return range.getClientRects()
  const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT)
  const fragment = document.createRange()
  const result: DOMRect[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue
    fragment.selectNodeContents(node)
    if (node === range.startContainer) fragment.setStart(node, range.startOffset)
    if (node === range.endContainer) fragment.setEnd(node, range.endOffset)
    if (!fragment.collapsed) result.push(...fragment.getClientRects())
  }
  return result
}

export function inkLines(range: Range, box: DOMRect) {
  const lines: { x: number; y: number; w: number; h: number }[] = []
  for (const r of textRects(range)) {
    if (!r.width || !r.height) continue
    const x = r.left - box.left, y = r.top - box.top
    const prev = lines.at(-1)
    if (prev && Math.abs(prev.y + prev.h / 2 - y - r.height / 2) < r.height / 2 && x <= prev.x + prev.w + 4) {
      const right = Math.max(prev.x + prev.w, x + r.width)
      const bottom = Math.max(prev.y + prev.h, y + r.height)
      prev.x = Math.min(prev.x, x)
      prev.y = Math.min(prev.y, y)
      prev.w = right - prev.x
      prev.h = bottom - prev.y
    } else lines.push({ x, y, w: r.width, h: r.height })
  }
  return lines
}

export interface InkRow { start: number; end: number; top: number; bottom: number }

// Measure once per gesture. Split only wrapped text runs so an inline link or
// bold span on the same line does not introduce a false row boundary.
export function inkRows(content: Element, origin: number) {
  const rows: InkRow[] = []
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let offset = 0
  function visit(node: Text, start: number, end: number) {
    range.setStart(node, start)
    range.setEnd(node, end)
    const rects = Array.from(range.getClientRects()).filter(r => r.width && r.height)
    if (!rects.length) return
    const first = rects[0], last = rects[rects.length-1]
    if (end-start > 1 && last.top >= first.bottom-1) {
      const mid = Math.floor((start+end)/2)
      visit(node,start,mid)
      visit(node,mid,end)
      return
    }
    const top = first.top-origin, bottom = first.bottom-origin
    const previous = rows.at(-1)
    if (previous && (top+bottom)/2 < previous.bottom && (top+bottom)/2 > previous.top) {
      previous.end = offset+end
      previous.top = Math.min(previous.top,top)
      previous.bottom = Math.max(previous.bottom,bottom)
    } else rows.push({ start:offset+start, end:offset+end, top, bottom })
  }
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text
    if (text.data.trim()) visit(text,0,text.length)
    offset += text.length
  }
  return rows
}

export function resizeCircle(item: Annotation, text: string, rows: InkRow[], edge: 'top' | 'bottom', y: number) {
  if (item.ink?.kind !== 'circle') return
  const { start } = item.ink
  const end = start + item.selectedText.length
  const first = rows.findIndex(r => r.end > start)
  let last = rows.length-1
  while (last >= 0 && rows[last].start >= end) last--
  if (first < 0 || last < first) return
  const up = edge === 'top'
  let index = up ? last : first
  if (up) {
    while (index > 0 && y <= (rows[index-1].top+rows[index-1].bottom)/2) index--
  } else {
    while (index < rows.length-1 && y >= (rows[index+1].top+rows[index+1].bottom)/2) index++
  }
  const row = rows[index]
  const offset = up ? (index === first ? start : row.start) : (index === last ? end : row.end)
  const next = resizeInk(item,text,up ? 'start' : 'end',offset)
  if (!next) return
  // Store extra breathing room in line-relative units, not viewport pixels.
  const padding = (up ? row.top-y : y-row.bottom) / Math.max(1,row.bottom-row.top)
  next.ink[up ? 'spaceAbove' : 'spaceBelow'] = Math.max(0, Math.min(3, padding))
  return next
}

export function circleBounds(lines: ReturnType<typeof inkLines>, ink: InkMark) {
  const first = lines[0], last = lines[lines.length-1]
  const x = Math.min(...lines.map(l => l.x))
  const y = first.y - (ink.spaceAbove ?? 0)*first.h
  const w = Math.max(...lines.map(l => l.x+l.w))-x
  const h = last.y + last.h*(1+(ink.spaceBelow ?? 0))-y
  return { x,y,w,h }
}

type Point = [number, number]

// Build both edges of a nib stroke around its centre. The phase is stable across
// repaints, so the mark does not change shape between preview and persistence.
function brush(points: Point[], phase: number) {
  const outer: Point[] = [], inner: Point[] = []
  const distances = [0]
  for (let i = 1; i < points.length; i++) {
    distances.push(distances[i-1] + Math.hypot(points[i][0]-points[i-1][0], points[i][1]-points[i-1][1]))
  }
  points.forEach(([x,y], i) => {
    const t = distances[i] / (distances.at(-1) || 1)
    const p = points[i-1] ?? points[i], q = points[i+1] ?? points[i]
    const angle = Math.atan2(q[1]-p[1], q[0]-p[0])
    const pressure = .8 + .18*Math.sin(9*t+phase) + .12*Math.sin(22*t) + .13*Math.sin(angle+.4)
    const width = .09 + pressure * Math.min(1, t*13, (1-t)*8)
    const nx = Math.sin(angle)*width, ny = Math.cos(angle)*width
    outer.push([x+nx, y-ny])
    inner.push([x-nx, y+ny])
  })
  const path = (list: Point[]) => 'M' + list.map(([x,y]) => x.toFixed(2)+','+y.toFixed(2)).join(' ')
  return { centre: path(points), fill: path([...outer, ...inner.reverse()])+'Z' }
}

export function penPath({ x, y, w, h }: ReturnType<typeof inkLines>[number], kind: InkMark['kind'], seed: number): { centre: string; fill: string } {
  const phase = seed * 2.39996
  const base = y+h+1
  const points: Point[] = []
  if (kind === 'box') {
    return { centre: `M${x-3} ${y-2}l${w+6} -.5v${h+5}l-${w+6} -.5Z`, fill: '' }
  }
  if (kind === 'brace') {
    const mid = y+h/2
    const side = (a: number, d: number) =>
      `M${a} ${y-2}C${a+d} ${y-2} ${a} ${mid-2} ${a+d} ${mid}C${a} ${mid+2} ${a+d} ${y+h+2} ${a} ${y+h+2}`
    return { centre: side(x-2,-8)+side(x+w+2,8), fill: '' }
  }
  if (kind === 'strike') return penPath({ x, y:y-h/2-1, w, h }, 'underline', seed)
  if (kind === 'marker') {
    const mid = y+h*.62
    return { centre: `M${x-1} ${mid} Q${x+w*.5} ${mid-1} ${x+w+1} ${mid}`, fill: '' }
  }
  if (kind === 'wave') {
    const cycles = Math.max(1, Math.round(w/10))
    for (let i = 0; i <= cycles*10; i++) {
      const t = i/(cycles*10)
      points.push([x+w*t,base+Math.sin(t*cycles*Math.PI*2)*1.6+.4*Math.cos(t*5+phase)])
    }
  } else if (kind === 'double') {
    const a = penPath({x,y:y-1,w,h}, 'underline',seed)
    const b = penPath({x:x+1,y:y+2.5,w:Math.max(1,w-2),h}, 'underline',seed+1)
    return { centre: a.centre+' '+b.centre, fill: a.fill+' '+b.fill }
  } else if (kind === 'underline') {
    for (let i = 0; i <= 48; i++) {
      const t = i/48
      points.push([x-2+(w+5)*t, base + 2*(1-t)**3 - .9*t + .55*Math.sin(6*t+phase)])
    }
  } else if (h > 34) {
    // Keep the corners clear of the first and last glyphs, even for tall lists.
    const rx = w/2+4, ry = h/2+2.7
    const radius = Math.min(10, rx*.68)
    const point = (a: number, sx: number, sy: number): Point => [
      (rx-radius)*sx + radius*Math.cos(a),
      (ry-radius)*sy + radius*Math.sin(a)
    ]
    const corners: Point[] = []
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j <= 8; j++) {
        corners.push(point(-Math.PI/2*(1+i+j/8), i<2 ? -1 : 1, i===0 || i===3 ? -1 : 1))
      }
    }
    const trace: Point[] = [[-rx*.4,-ry], ...corners, [-rx*.58,-ry+.9]]
    for (let i=1; i<trace.length; i++) {
      const [ax,ay] = trace[i-1], [bx,by] = trace[i]
      const steps = Math.max(1,Math.ceil(Math.hypot(bx-ax,by-ay)/10))
      for (let j=0; j<steps; j++) {
        const u = ax+(bx-ax)*j/steps, v = ay+(by-ay)*j/steps
        points.push([x+w/2+u+.7*Math.sin(phase+v/ry*3), y+h/2+v+.75*Math.cos(phase+u/rx*4)])
      }
    }
  } else {
    const rx = w/2+2.5, ry = h/2+2.7
    const power = Math.max(.56, Math.min(.9, 2.6*ry/rx))
    const curve = (v: number) => Math.sign(v)*Math.abs(v)**power
    for (let i = 0; i <= 128; i++) {
      const a = -1.72 - (Math.PI*2+.34)*i/128
      const u = curve(Math.cos(a)), v = curve(Math.sin(a))
      const drift = .7*Math.sin(phase+u*3) - .8*u + .85*i/128
      points.push([x+w/2 + rx*u + .65*Math.sin(a*3+phase), y+h/2 + ry*v + drift])
    }
  }
  return brush(points, phase)
}

export function arrowPath(x: number, top: number, dx: number, dy: number, height: number) {
  // The tail remains under the pointer as the tip switches sides of the line.
  const below = dy > height/2
  const y = below ? top + height : top
  const tailY = top + dy
  const bend = Math.min(44, Math.hypot(dx, tailY-y)*.23) * (below ? 1 : -1)
  const cx = x + dx*.43, cy = (y+tailY)/2 + bend
  const t = Math.atan2(cy-y, cx-x)
  const wing = (a: number) => [x+9*Math.cos(a), y+9*Math.sin(a)]
  return `M${x+dx} ${tailY} Q${cx} ${cy} ${x} ${y} M${wing(t-.45)} L${x} ${y} ${wing(t+.45)}`
}
