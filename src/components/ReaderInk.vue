<script setup lang="ts">
import { computed, inject, useId, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import type { Annotation } from '../types'
import StickyInk from './StickyInk.vue'
import { inkPaths, inkLabels, isSymbolPen, circleBounds, inkRows, resizeCircle, type InkRow, peekInk, sameInkRange, inkGroup, activeInk, resizeInk, inkOffsetAtPoint, type InkEdge, editInk, arrowDraft, arrowPath, inkLines, inkRange, moveInk, penPath } from '../readerInk'

const props = defineProps<{ items: Annotation[]; dark?: boolean }>()
const move = inject(moveInk)
const edit = inject(editInk)
const peek = inject(peekInk)
function hoverPin(e: PointerEvent, item: Annotation) {
  if (item.ink?.kind === 'margin' && item.note) peek?.(item,e.clientY)
}
const editing = inject(activeInk)
const draft = inject(arrowDraft)
const maskPrefix = useId()
const layer = ref<SVGSVGElement>()
type Handle = { edge: InkEdge | 'top' | 'bottom'; x: number; y: number; textX: number; textY: number }
type Stroke = { stickyTop?: number; pin?: { x: number; y: number; from: number; anchor: number }; markerWidth?: number; handles?: Handle[]; item: Annotation; d: string; fill?: string; tip?: { x: number; y: number; height: number }; dx: number; dy: number }
const strokes = shallowRef<Stroke[]>([])
const resizing = shallowRef<{
  id: number; original: Annotation; edge: Handle['edge']; rows: InkRow[]; text: string; preview: Stroke
  x: number; y: number; insetX: number; insetY: number
}>()
const visibleStrokes = computed(() => {
  const active = resizing.value
  return active ? strokes.value.map(s => s.item.id === active.original.id ? active.preview : s) : strokes.value
})
const drag = shallowRef<{ id: number; stroke: Stroke; dx: number; dy: number }>()
let observer: ResizeObserver | undefined
let mutation: MutationObserver | undefined
let content: Element | null
let frame = 0

const decorated = new Set<Element>()
function clearDecorations() {
  for (const element of decorated) element.classList.remove('ink-marked')
  decorated.clear()
}
function measure() {
  if (!layer.value || !content) return
  const box = layer.value.getBoundingClientRect()
  clearDecorations()
  const next: Stroke[] = []
  const links = content.querySelectorAll('a, mark.reader-highlight')
  const marked = new Set<string>()
  for (const item of props.items) {
    if (!item.ink) continue
    const range = inkRange(content, item)
    if (!range) continue
    if (inkGroup(item.ink.kind) === 'line') {
      const key = item.ink.kind + ':' + item.ink.start + ':' + item.selectedText.length
      if (marked.has(key)) continue
      marked.add(key)
      for (const element of links) {
        if (!range.intersectsNode(element)) continue
        element.classList.add('ink-marked')
        decorated.add(element)
      }
    }
    const lines = inkLines(range, box)
    if (!lines.length) continue
    if (item.ink.kind === 'sticky') {
      next.push({ item, stickyTop: lines[0].y, d: '', dx: 0, dy: 0 })
    } else if (isSymbolPen(item.ink.kind) || item.ink.kind === 'margin') {
      const symbol = isSymbolPen(item.ink.kind)
      const x = symbol ? content.getBoundingClientRect().left-box.left-12 : box.width-7
      let y = lines[0].y + lines[0].h/2
      while (next.some(s => s.pin && Math.abs(s.pin.y-y)<17 && s.pin.x===x)) y += 18
      const d = lines.map(l => `M${l.x} ${l.y+l.h+1}h${l.w}`).join(' ')
      next.push({ item, pin: { x, y, from: lines[0].x+lines[0].w+5, anchor: lines[0].y+lines[0].h/2 }, d, dx: 0, dy: 0 })
    } else if (item.ink.kind === 'arrow') {
      const first = lines[0]
      const x = first.x + first.w/2, y = first.y - 3
      const dx = Math.max(10-x, Math.min(box.width-x-10, item.ink.dx ?? (x < box.width/2 ? 55 : -55)))
      const dy = item.ink.dy ?? -24
      next.push({ item, tip: { x, y, height: first.h+6 }, dx, dy, d: '' })
    } else {
      next.push(textStroke(item, lines))
    }
  }
  strokes.value = next
}
function textStroke(item: Annotation, lines: ReturnType<typeof inkLines>): Stroke {
  const { kind, start } = item.ink!
  const seed = item.ink!.seed ?? start + item.selectedText.length
  const bounds = ['circle', 'box', 'brace'].includes(kind) ? circleBounds(lines,item.ink!) : undefined
  const has = (pen: string) => props.items.some(other => other.ink?.kind === pen && sameInkRange(item, other))
  const offset = kind === 'wave' && has('underline') ? 4
    : kind === 'double' ? (has('underline') ? 4 : 0) + (has('wave') ? 5 : 0) : 0
  const rows = offset ? lines.map(line => ({ ...line, y: line.y + offset })) : lines
  const paths = (bounds ? [bounds] : rows).map((line,index) => penPath(line, kind, seed + index))
  const first = lines[0], last = lines[lines.length-1]
  function endpoint(edge: InkEdge, line: typeof first): Handle {
    const left = edge === 'start'
    const textX = left ? line.x : line.x + line.w
    const textY = line.y + line.h/2
    const direction = left ? 1 : -1
    if (bounds && (kind === 'box' || kind === 'brace')) {
      const x = (left ? bounds.x : bounds.x + bounds.w) - direction * (kind === 'brace' ? 10 : 3)
      const y = kind === 'brace' ? bounds.y + bounds.h/2 : bounds.y - 2
      return { edge, textX, textY, x, y }
    }
    if (kind !== 'circle') {
      const y = kind === 'marker' ? textY : kind === 'strike' ? line.y + 2 : line.y + line.h + 2 + offset
      return { edge, textX, textY, x: textX, y }
    }
    const x = (left ? bounds!.x : bounds!.x+bounds!.w) - direction*(bounds!.h > 34 ? 4 : 3)
    const y = bounds!.y + bounds!.h/2
    return { edge, textX, textY, x, y }
  }
  const handles = [endpoint('start', first), endpoint('end', last)]
  if (bounds && kind === 'circle') {
    const x = bounds.x+bounds.w/2
    const bottom = bounds.y+bounds.h
    handles.push(
      { edge:'top', x, y:bounds.y-2, textX:x, textY:bounds.y },
      { edge:'bottom', x, y:bottom+3, textX:x, textY:bottom }
    )
  }
  return {
    item, d: paths.map(p => p.centre).join(' '), fill: paths.map(p => p.fill).join(' '), dx: 0, dy: 0,
    markerWidth: kind === 'marker' ? first.h*.68*(item.ink?.weight ?? 1) : undefined,
    handles
  }
}

function beginResize(e: PointerEvent, stroke: Stroke, handle: Handle) {
  if (e.button || resizing.value || drag.value || !content || !layer.value) return
  const target = e.currentTarget as Element
  target.setPointerCapture(e.pointerId)
  const box = layer.value.getBoundingClientRect()
  resizing.value = {
    rows: handle.edge === 'top' || handle.edge === 'bottom' ? inkRows(content,box.top) : [],
    id: e.pointerId, original: stroke.item, edge: handle.edge, text: content.textContent ?? '', preview: stroke,
    x: e.clientX, y: e.clientY,
    insetX: box.left + handle.textX - e.clientX,
    insetY: box.top + handle.textY - e.clientY
  }
}

function resize(e: PointerEvent) {
  const active = resizing.value
  if (!active || active.id !== e.pointerId || !content || !layer.value) return
  const box = layer.value.getBoundingClientRect()
  let item
  if (active.edge === 'top' || active.edge === 'bottom') {
    item = resizeCircle(active.original, active.text, active.rows, active.edge, e.clientY+active.insetY-box.top)
  } else {
    const offset = inkOffsetAtPoint(content, e.clientX + active.insetX, (active.original.ink?.kind === 'circle' ? active.y : e.clientY) + active.insetY)
    if (offset == null) return
    item = resizeInk(active.original, active.text, active.edge, offset)
    if (item?.selectedText === active.preview.item.selectedText) return
  }
  if (!item || props.items.some(other => other.id !== item.id && other.ink?.start === item.ink.start &&
      other.ink.kind === item.ink.kind && other.selectedText === item.selectedText)) return
  const range = inkRange(content, item)
  if (!range) return
  const lines = inkLines(range, box)
  if (lines.length) resizing.value = { ...active, preview: textStroke(item, lines) }
}

function finishResize(e: PointerEvent) {
  if (resizing.value?.id !== e.pointerId) return
  resize(e)
  const { original, preview, x, y } = resizing.value
  resizing.value = undefined
  if (Math.hypot(x-e.clientX, y-e.clientY) < 3) {
    edit?.(original, x, y, (e.currentTarget as Element).parentElement?.querySelector('.ink-hit')?.getBoundingClientRect())
  } else if (preview.item.selectedText !== original.selectedText ||
    (preview.item.ink?.spaceAbove ?? 0) !== (original.ink?.spaceAbove ?? 0) ||
    (preview.item.ink?.spaceBelow ?? 0) !== (original.ink?.spaceBelow ?? 0)) {
    move?.(original, preview.item.ink!, preview.item.selectedText)
  }
}

function schedule() {
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; measure() })
}
onMounted(() => {
  content = layer.value!.parentElement!.querySelector('.region-content')
  if (!content) return
  measure()
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(schedule)
    observer.observe(content)
    observer.observe(layer.value!)
  }
  mutation = new MutationObserver(schedule)
  mutation.observe(content, { childList: true, subtree: true, characterData: true })
  content.addEventListener('scroll', schedule, true)
  document.fonts?.addEventListener('loadingdone', schedule)
})
watch(() => props.items, measure, { flush: 'post' })
onUnmounted(() => {
  clearDecorations()
  observer?.disconnect()
  mutation?.disconnect()
  content?.removeEventListener('scroll', schedule, true)
  document.fonts?.removeEventListener('loadingdone', schedule)
  window.removeEventListener('keydown', cancel, true)
  if (frame) cancelAnimationFrame(frame)
})
watch(() => !!drag.value || !!resizing.value, active => {
  if (active) window.addEventListener('keydown', cancel, true)
  else window.removeEventListener('keydown', cancel, true)
})
function cancel(e: KeyboardEvent) {
  if (e.key !== 'Escape' || (!drag.value && !resizing.value)) return
  e.stopImmediatePropagation()
  resizing.value = undefined
  drag.value = undefined
}
function arrowOffset(s: Stroke) {
  if (drag.value?.stroke === s) return drag.value
  if (s.item.id === 'preview' && draft?.value) return draft.value
  return s
}
function arrow(s: Stroke) {
  const { dx, dy } = arrowOffset(s)
  return arrowPath(s.tip!.x, s.tip!.y, dx, dy, s.tip!.height)
}
function openEdit(e: MouseEvent, s: Stroke) {
  if (s.item.id === 'preview' || window.getSelection()?.toString()) return
  edit?.(s.item, e.clientX, e.clientY, (e.currentTarget as Element).getBoundingClientRect())
}
function start(e: PointerEvent, stroke: Stroke) {
  if (e.button || drag.value) return
  const handle = e.currentTarget as Element
  handle.setPointerCapture(e.pointerId)
  drag.value = { id: e.pointerId, stroke, dx: stroke.dx, dy: stroke.dy }
}
function update(e: PointerEvent) {
  const active = drag.value
  if (!active || active.id !== e.pointerId) return
  const box = layer.value!.getBoundingClientRect()
  const tip = active.stroke.tip!
  const dx = Math.max(10,Math.min(box.width-10,e.clientX-box.left))-tip.x
  const dy = e.clientY-box.top-tip.y
  if (Math.hypot(dx,dy > tip.height/2 ? dy-tip.height : dy) >= 14) drag.value = { ...active, dx, dy }
}
function finish(e: PointerEvent) {
  const active = drag.value
  if (!active || active.id !== e.pointerId) return
  drag.value = undefined
  const { stroke, dx, dy } = active
  if (dx !== stroke.dx || dy !== stroke.dy) move?.(stroke.item, { ...stroke.item.ink!, dx, dy })
}
</script>
<template>
  <svg ref="layer" class="reader-ink" :class="{ dragging: drag, resizing, dark, marked: strokes.some(s => s.markerWidth) }" aria-hidden="true">
    <g v-for="(s,index) in visibleStrokes" :key="s.item.id"
      :style="{ color: dark ? `color-mix(in srgb, ${s.item.color} 68%, white)` : s.item.color, '--weight': s.item.ink?.weight ?? 1, '--density': s.item.ink?.opacity ?? 1 }" :class="{ preview: s.item.id === 'preview', adjusting: editing?.id === s.item.id || resizing?.original.id === s.item.id }">
      <template v-if="s.pin">
        <path v-if="s.pin.x > s.pin.from + 20" class="note-leader" :d="`M${s.pin.from} ${s.pin.anchor} L${s.pin.x-10} ${s.pin.y}`" />
        <path :d="s.d" class="pin-anchor" />
        <g class="ink-pin" @pointerenter="hoverPin($event,s.item)" @pointerleave="peek?.()" :transform="`translate(${s.pin.x} ${s.pin.y})`" @click.stop.prevent="openEdit($event,s)">
          <rect x="-10" y="-10" width="20" height="20" fill="transparent" />
          <path v-if="s.item.ink?.kind === 'star'" class="hand-star" pathLength="1"
            :class="{ fresh: Date.now()-s.item.createdAt < 500 }"
            d="M-7 -2 Q-2 -3 8 -3 L-5 7 Q-3 -1 0 -8 Q3 -2 5 6 L-7 -2" />
          <title>{{ inkLabels[s.item.ink!.kind] }}</title>
          <path v-if="s.item.ink?.kind !== 'star' && s.item.ink?.kind !== 'margin'" class="hand-star"
            transform="scale(.83) translate(-12 -12)" :d="inkPaths[s.item.ink!.kind]" />
          <path v-if="s.item.ink?.kind === 'margin'" class="margin-pin" d="M-7 -4Q-7 -7 -4 -7H5Q8 -7 8 -4V3Q8 6 5 6H-1L-6 9V6Q-7 6 -7 3Z M-4 -2H5 M-4 1H2" />
        </g>
      </template>
      <path v-else-if="s.markerWidth" class="wash" :d="s.d" :stroke-width="s.markerWidth"
        :class="{ fresh: Date.now()-s.item.createdAt < 500 }" pathLength="1" />
      <template v-else-if="s.fill">
        <mask :id="maskPrefix+'-'+index" maskUnits="userSpaceOnUse" x="-20" y="-100%" width="120%" height="300%">
          <path :d="s.d" fill="none" stroke="white" stroke-width="5" stroke-linejoin="round"
            :class="{ fresh: Date.now()-s.item.createdAt < 500 }" pathLength="1" />
        </mask>
        <path class="nib" :d="s.fill" :mask="'url(#'+maskPrefix+'-'+index+')'" />
      </template>
      <path v-else-if="s.tip" class="ink-arrow" :d="arrow(s)" />
      <path v-else-if="s.stickyTop == null" class="ink-arrow" :d="s.d" />
      <path v-if="!s.pin && s.stickyTop == null" class="ink-hit" :d="s.tip ? arrow(s) : s.d" @click.stop.prevent="openEdit($event,s)" />
      <g v-for="handle in s.handles" :key="handle.edge" class="ink-grip"
        :class="{ held: resizing?.edge === handle.edge && resizing.original.id === s.item.id, vertical: handle.edge === 'top' || handle.edge === 'bottom' }"
        @pointerdown.stop.prevent="beginResize($event,s,handle)" @pointermove="resize" @pointerup.stop="finishResize"
        @lostpointercapture="resizing = undefined" @click.stop.prevent @mouseup.stop>
        <circle class="ink-handle" :data-edge="handle.edge" :cx="handle.x" :cy="handle.y" r="8" />
        <g v-if="s.item.ink?.kind === 'circle'" :transform="`translate(${handle.x} ${handle.y})`">
          <rect class="grip-area" x="-15" y="-8" width="30" height="16" />
          <rect class="grip-mark" x="-7" y="-2.5" width="14" height="5" rx="2.5" />
        </g>
        <circle v-else class="ink-dot" :cx="handle.x" :cy="handle.y" r="3.5" />
      </g>
      <circle v-if="s.tip" r="9" :cx="s.tip.x+arrowOffset(s).dx" :cy="s.tip.y+arrowOffset(s).dy"
        @pointerdown.stop.prevent="start($event,s)" @pointermove="update" @pointerup.stop="finish"
        @lostpointercapture="drag = undefined" @click.stop @mouseup.stop />
    </g>
  </svg>
  <template v-for="s in visibleStrokes" :key="s.item.id">
    <StickyInk v-if="s.stickyTop != null" :item="s.item" :top="s.stickyTop" />
  </template>
</template>
<style scoped>
.reader-ink { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; overflow:visible; z-index:2 }
 .nib { fill:currentColor; stroke:currentColor; stroke-width:max(0px, calc((var(--weight) - 1) * 1.8px)); stroke-linejoin:round }
.nib, .ink-arrow, .hand-star, .margin-pin { opacity:var(--density) }
.wash { stroke:currentColor; stroke-opacity:calc(.38 * var(--density)); fill:none; stroke-linecap:butt }
.reader-ink.marked { mix-blend-mode:multiply }
.reader-ink.marked.dark { mix-blend-mode:screen }
.dark .wash { stroke-opacity:calc(.27 * var(--density)) }
.ink-pin { pointer-events:all; cursor:pointer }
g.preview .ink-pin { pointer-events:none }
.hand-star, .margin-pin { stroke:currentColor; stroke-width:calc(1.6px * var(--weight)); stroke-linejoin:round; stroke-linecap:round; fill:transparent }
.hand-star { fill:color-mix(in srgb,currentColor 14%,transparent) }
.pin-anchor { fill:none; stroke:currentColor; opacity:0; stroke-width:1.3; stroke-dasharray:2 3 }
g:hover > .pin-anchor, g.preview > .pin-anchor { opacity:.85 }
.note-leader { fill:none; stroke:currentColor; stroke-dasharray:2 4; opacity:0 }
g:hover > .note-leader { opacity:.45 }
.ink-pin:hover { filter:drop-shadow(0 1px 3px color-mix(in srgb,currentColor 32%,transparent)) }

.ink-arrow { fill:none; stroke:currentColor; stroke-width:calc(1.7px * var(--weight)); stroke-linecap:round; stroke-linejoin:round }
.ink-hit { pointer-events:stroke; stroke:transparent; stroke-width:7; fill:none; cursor:pointer }
g:hover .ink-hit { stroke:currentColor; stroke-opacity:.055 }
circle { pointer-events:all; fill:transparent; cursor:grab; touch-action:none }
g.preview .ink-hit, g.preview circle { pointer-events:none }
g:hover > circle,.dragging g > circle { fill:currentColor; fill-opacity:.22 }
.dragging circle { cursor:grabbing }
.ink-grip { cursor:ew-resize; touch-action:none; opacity:0 }
.ink-grip.vertical { cursor:ns-resize }
.ink-grip .ink-handle, .grip-area { cursor:inherit; fill:transparent; pointer-events:none }
g:not(.preview) > .ink-grip .ink-handle { pointer-events:all; r:6px; fill-opacity:0 }
.ink-grip:not(.vertical) rect { transform:rotate(90deg) }
.grip-mark { stroke:var(--surface-raised,white); stroke-width:1.5; fill:currentColor; pointer-events:none }
.ink-grip:is(:hover,.held) .grip-mark { x:-9px; width:18px; filter:drop-shadow(0 1px 2px #0003) }
.reader-ink.resizing g.adjusting > .ink-grip:not(.held) { opacity:.24 }
.ink-grip .ink-dot {
  fill:currentColor; fill-opacity:1; pointer-events:none;
  stroke:var(--surface-raised, white); stroke-width:1.5;
  filter:drop-shadow(0 1px 2px #0002);
}
g:not(.preview):is(:hover,.adjusting) > .ink-grip { opacity:1 }
g:not(.preview):is(:hover,.adjusting) > .ink-grip :is(.ink-handle,.grip-area) { pointer-events:all }
.ink-grip:hover .ink-dot { r:4.5px }
.reader-ink.resizing :is(.ink-hit,circle,rect) { pointer-events:none !important }
@media (prefers-reduced-motion:no-preference) {
  .ink-grip { transition:opacity .1s }
  .grip-mark { transition:x .1s,width .1s }
  .ink-dot { transition:r .1s }
  .fresh { stroke-dasharray:1; animation:ink-write .24s cubic-bezier(.32,.1,.24,1) }
  .nib, .ink-arrow { transition:color .14s ease-out }
  @keyframes ink-write { from {stroke-dashoffset:1} to {stroke-dashoffset:0} }
}
</style>
