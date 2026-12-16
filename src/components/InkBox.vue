<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { inkPaths as paths, inkColors, inkLabels, type Pen, type PenStyle } from '../readerInk'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ open: boolean; dark: boolean; active?: Pen; selection?: { top:number; left:number; width:number; height:number }; undoable: boolean; quiet: boolean }>()
const emit = defineEmits<{
  toggle: []; close: []; stop: []; undo: []
  adjust: [pen: Pen, style: PenStyle]; apply: [pen: Pen, style: PenStyle]; preview: [pen?: Pen, style?: PenStyle]
}>()
const panel = ref<HTMLElement>()
const manual = ref<{ x:number; y:number }>()
let drag: { id:number; dx:number; dy:number } | undefined
function beginDrag(event: PointerEvent) {
  if (!panel.value || event.button !== 0 || drag || (event.target as Element).closest('button')) return
  const rect = panel.value.getBoundingClientRect()
  const header = event.currentTarget as HTMLElement
  header.setPointerCapture(event.pointerId)
  drag = { id:event.pointerId, dx:event.clientX-rect.left, dy:event.clientY-rect.top }
}
function movePanel(event: PointerEvent) {
  if (!panel.value || drag?.id !== event.pointerId) return
  const box = panel.value.parentElement!.parentElement!.getBoundingClientRect()
  manual.value = { x:event.clientX-drag.dx-box.left, y:event.clientY-drag.dy-box.top }
}
function endDrag(event: PointerEvent) {
  if (drag?.id === event.pointerId) drag = undefined
}
function resetPosition(event: MouseEvent) {
  if (!(event.target as Element).closest('button')) manual.value = undefined
}
watch([panel, () => props.selection], ([element], _, cleanup) => {
  drag = undefined
  if (!element) return
  const dock = element.parentElement!
  const column = dock.parentElement!
  function place() {
    if (!element) return
    const box = column.getBoundingClientRect()
    const selection = props.selection
    const anchor = dock.getBoundingClientRect()
    const style = element.style
    element.classList.toggle('compact', !!selection || box.width < 560 || box.height < 520)
    style.width = Math.min(284, box.width-16)+'px'
    if (manual.value) {
      style.maxHeight = Math.max(1,box.height-16)+'px'
      style.right = style.bottom = 'auto'
      style.left = box.left + Math.max(8,Math.min(manual.value.x,box.width-element.offsetWidth-8)) - anchor.left+'px'
      style.top = box.top + Math.max(8,Math.min(manual.value.y,box.height-element.offsetHeight-8)) - anchor.top+'px'
      style.transformOrigin = 'top left'
      return
    }
    if (!selection) {
      style.left = style.top = style.transformOrigin = ''
      style.right = '0'
      style.bottom = dock.offsetHeight+10+'px'
      style.maxHeight = Math.max(145,anchor.top-box.top-18)+'px'
      return
    }
    const gap = 10
    const width = element.offsetWidth
    const height = element.scrollHeight + 2
    const above = selection.top-gap-box.top-8
    const below = box.bottom-8-selection.top-selection.height-gap
    const right = selection.left+selection.width+gap
    const left = selection.left-gap-width
    const side = below < height && above < height && (right+width <= box.right-8 || left >= box.left+8)
    const up = below < height && above > below
    const room = side ? box.height-16 : Math.max(above,below)
    style.maxHeight = Math.max(1,Math.min(box.height-16,Math.max(145,room)))+'px'
    const h = element.offsetHeight
    const x = side ? (right+width <= box.right-8 ? right : left) : selection.left+(selection.width-width)/2
    const y = side ? selection.top-12 : up ? selection.top-gap-h : selection.top+selection.height+gap
    style.right = style.bottom = 'auto'
    style.left = Math.max(box.left+8,Math.min(x,box.right-width-8))-anchor.left+'px'
    style.top = Math.max(box.top+8,Math.min(y,box.bottom-h-8))-anchor.top+'px'
    style.transformOrigin = side ? 'center' : up ? 'bottom center' : 'top center'
  }
  place()
  cleanup(watch(manual, place))
  if (typeof ResizeObserver === 'undefined') return
  const observer = new ResizeObserver(place)
  observer.observe(column)
  observer.observe(dock)
  cleanup(() => observer.disconnect())
}, { flush: 'post' })
const current = ref<Pen>('marker')
const colors = { 蜜黄:inkColors.marker, 朱砂:inkColors.underline, 胭脂:inkColors.arrow, 靛蓝:inkColors.circle, 松绿:inkColors.margin, 紫藤:'#9262b5' }
const styles = ref(Object.fromEntries((Object.keys(inkLabels) as Pen[]).map(p =>
  [p, { color: inkColors[p], weight: 1, opacity: 1 }])) as Record<Pen,PenStyle>)
const style = computed(() => styles.value[current.value])
function preview(pen = current.value) {
  if (props.selection) emit('preview',pen,{ ...styles.value[pen] })
}
function choose(pen: Pen) {
  current.value = pen
  emit('apply',pen,{ ...styles.value[pen] })
}
watch(style, value => {
  if (props.open && props.active === current.value) emit('adjust',current.value,{ ...value })
  if (props.open && props.selection) preview()
}, { deep: true })
watch(() => props.open, open => {
  if (!open && props.selection) emit('preview')
})
</script>
<template>
  <div class="ink-box" :class="{ dark, quiet: quiet && !active && !open }" @mousedown.prevent>
    <Transition name="case">
      <section v-if="open" ref="panel" class="case-panel" role="group" aria-label="批注笔盒" @pointerleave="emit('preview')">
        <header title="拖动笔盒，双击恢复自动定位" @pointerdown="beginDrag" @pointermove="movePanel"
          @pointerup="endDrag" @pointercancel="endDrag" @lostpointercapture="endDrag" @dblclick="resetPosition">
          <strong>笔盒</strong>
          <span>{{ selection ? '选笔即标记' : '选笔后拖选文字' }}</span>
          <button aria-label="撤销笔迹" title="撤销笔迹" :disabled="!undoable" @click="emit('undo')">
            <svg viewBox="0 0 24 24"><path d="M9 5L4 10L9 15M5 10H14C22 10 22 20 13 20"/></svg>
          </button>
          <button aria-label="收起笔盒" @click="emit('close')"><AppIcon name="close" :size="13"/></button>
        </header>
        <div class="pens">
          <button v-for="(label,pen) in inkLabels" :key="pen" :aria-pressed="current===pen" :style="{ '--pigment': styles[pen].color }"
            @pointerenter="preview(pen)" @focus="preview(pen)" @click="choose(pen)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="paths[pen]"/></svg>
            {{ label }}
          </button>
        </div>
        <div class="swatches" @pointerenter="preview()">
          <button v-for="(color,label) in colors" :key="color" :aria-label="label" :title="label"
            :aria-pressed="color===style.color" :style="{ '--pigment': color }"
            @click="style.color=color"/>
          <button title="恢复默认笔触" aria-label="恢复默认笔触" @click="styles[current]={color:inkColors[current],weight:1,opacity:1}">
            <svg viewBox="0 0 24 24"><path d="M4 5V11H10M4 11A8 8 0 1 1 6 18"/></svg>
          </button>
        </div>
        <div class="settings" :style="{ '--pigment': style.color }" @pointerenter="preview()">
          <label>粗细<input v-model.number="style.weight" type="range" min="1" max="1.7" step=".1" @mousedown.stop /></label>
          <label>浓度<input v-model.number="style.opacity" type="range" min=".4" max="1" step=".05" @mousedown.stop /></label>
        </div>
        <button class="use-pen" :style="{ '--pigment':style.color }" @click="choose(current)">
          <svg viewBox="0 0 24 24"><path :d="paths[current]" :style="{strokeWidth:style.weight*1.7,opacity:style.opacity}"/></svg>
          {{ selection ? '应用' : '使用' }}{{ inkLabels[current] }}
        </button>
      </section>
    </Transition>
    <div class="case-handle">
      <button class="opener" :aria-expanded="open" aria-label="笔盒" title="笔盒" @click="emit('toggle')">
        <svg v-if="!active" viewBox="0 0 28 28" aria-hidden="true">
          <path d="M5 22L8 11L17 7L21 11L17 20Z" fill="currentColor" fill-opacity=".08"/>
          <path d="M5 22L12 15M15 6L21 12M17 5L20 2L25 7L22 10"/>
          <circle cx="13" cy="14" r="1.6" fill="#cf714f" stroke="none"/>
          <path d="M10 24Q16 22 24 23" stroke="#cf714f"/>
        </svg>
        <template v-else>
          <svg viewBox="0 0 24 24" :style="{color:styles[active].color}"><path :d="paths[active]"/></svg>
          {{ inkLabels[active] }}
        </template>
      </button>
      <button v-if="active" title="结束标记 (Esc)" aria-label="结束标记" @click="emit('stop')"><AppIcon name="close" :size="13"/></button>
    </div>
  </div>
</template>
<style scoped>
.ink-box { position:absolute; bottom:24px; right:22px; z-index:12; color:var(--ink); font:13px var(--ui-font); user-select:none }
.ink-box button { display:flex; align-items:center; justify-content:center; gap:5px; color:inherit; background:none; border:none; border-radius:9px; cursor:pointer; font:inherit; padding:0; transition:background .14s, transform .14s }
.ink-box button:hover { background:color-mix(in srgb,var(--ink) 6%,transparent) }
.ink-box button:active { transform:scale(.94) }
.ink-box button:disabled { opacity:.32; cursor:default }
.ink-box svg { width:18px; height:18px; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round }
.case-panel,.case-handle { border:1px solid color-mix(in srgb,var(--border) 90%,var(--ink)); background:var(--surface-raised); box-shadow:0 2px 4px #151c2410,0 10px 32px #151c2417 }
.case-handle { display:flex; align-items:center; border-radius:22px; padding:3px; transition:opacity .18s }
.quiet:not(:hover,:focus-within) .case-handle { opacity:.16 }
.case-handle button { width:26px; height:28px; border-radius:18px }
.case-handle .opener { width:auto; min-width:32px; height:32px; padding:0 5px }
.case-handle .opener svg { width:21px; height:21px }
.case-panel { position:absolute; right:0; bottom:50px; width:min(284px,calc(100vw - 48px)); padding:13px; border-radius:19px; max-height:calc(100vh - 165px); overflow:auto; transform-origin:bottom right }
header,.swatches,.settings { display:flex; align-items:center; gap:6px }
header { padding:0 1px 9px; cursor:grab; touch-action:none; position:sticky; top:0; background:var(--surface-raised); z-index:1 }
header:active { cursor:grabbing }
header strong::before { content:''; display:inline-block; width:9px; height:14px; margin-right:6px; vertical-align:-1px; background:radial-gradient(circle,var(--muted) 1px,transparent 1.3px) 0 0/4px 5px }
header strong { font-size:15px; letter-spacing:.05em }
header span { flex:1; color:var(--muted); font-size:11px; padding-left:3px }
header button,.swatches button { width:26px; height:26px; color:var(--muted) }
.pens { display:grid; grid-template-columns:repeat(4,1fr); gap:4px }
.pens button { flex-direction:column; height:58px; font-size:11px; border-radius:12px }
.pens svg { width:24px; height:24px; color:var(--pigment); transition:transform .16s }
.dark .pens svg,.dark .opener svg { filter:brightness(1.4) }
.pens button:hover svg { transform:translateY(-2px) rotate(-5deg) }
.pens button[aria-pressed=true],.use-pen { background:color-mix(in srgb,var(--pigment) 13%,transparent) }
.swatches { justify-content:space-between; border-top:1px solid var(--border); margin:12px 0 9px; padding-top:10px }
.swatches button[aria-pressed]::before { content:''; width:16px; height:16px; border-radius:50%; background:var(--pigment) }
.swatches button[aria-pressed=true]::before { outline:1.5px solid var(--pigment); outline-offset:2px }
.settings { gap:12px; padding:0 5px }
.settings label { flex:1; display:flex; align-items:center; gap:8px; color:var(--muted); font-size:11px; white-space:nowrap }
.settings input { width:0; flex:1; min-width:0; appearance:none; background:transparent; height:18px; cursor:pointer; margin:0 }
.settings input::-webkit-slider-runnable-track { height:4px; border-radius:4px; background:linear-gradient(90deg,var(--border),var(--pigment)) }
.settings input::-webkit-slider-thumb { appearance:none; width:12px; height:12px; margin-top:-4px; border-radius:50%; background:var(--surface-raised); border:2px solid var(--pigment); box-shadow:0 1px 3px #101b2426 }
.compact { padding:9px }
.compact .pens button { height:44px; gap:2px }
.compact .pens svg { width:19px; height:19px }
.compact .swatches { padding-top:5px; margin:6px 0 }
.compact .use-pen { margin-top:7px; height:28px }
.compact header { padding-bottom:5px }

.ink-box .use-pen { margin-top:14px; width:100%; height:34px; background:color-mix(in srgb,var(--pigment) 15%,transparent); font-weight:500 }
.use-pen svg { color:var(--pigment) }
.case-enter-active,.case-leave-active { transition:transform .17s ease,opacity .14s }
.case-enter-from,.case-leave-to { opacity:0; transform:translateY(6px) scale(.96) }
@media (prefers-reduced-motion:reduce) { .ink-box * { transition:none!important } }
@media print { .ink-box { display:none } }
</style>
