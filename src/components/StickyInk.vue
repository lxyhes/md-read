<script setup lang="ts">
import { computed, inject, shallowRef } from 'vue'
import { editInk, moveInk } from '../readerInk'
import type { Annotation } from '../types'

const props = defineProps<{ item: Annotation; top: number }>()
const edit = inject(editInk)
const move = inject(moveInk)
const drag = shallowRef<{ id:number; x:number; y:number; dx:number; dy:number }>()
const right = computed(() => -(drag.value?.dx ?? props.item.ink?.dx ?? 0))
const position = computed(() => props.top + (drag.value?.dy ?? props.item.ink?.dy ?? 0))
let moved = false
function start(e: PointerEvent) {
  if (e.button || drag.value) return
  const el = e.currentTarget as HTMLElement
  el.setPointerCapture(e.pointerId)
  moved = false
  drag.value = { id:e.pointerId, x:e.clientX, y:e.clientY, dx:-right.value, dy:position.value-props.top }
}
function update(e: PointerEvent) {
  const d = drag.value
  if (!d || d.id !== e.pointerId) return
  const x = e.clientX-d.x, y = e.clientY-d.y
  if (!moved && Math.hypot(x,y)<4) return
  moved = true
  const el = e.currentTarget as HTMLElement
  const minX = Math.min(0, el.offsetWidth-el.parentElement!.clientWidth)
  drag.value = { id:d.id, x:e.clientX, y:e.clientY,
    dx: Math.min(0, Math.max(minX,d.dx+x)), dy: Math.max(-props.top,d.dy+y) }
}
function finish(e: PointerEvent) {
  update(e)
  const d = drag.value
  if (!d || d.id !== e.pointerId) return
  drag.value = undefined
  if (moved) move?.(props.item, { ...props.item.ink!, dx:d.dx, dy:d.dy })
}
function open(e: MouseEvent) {
  if (!moved || !e.detail) edit?.(props.item,e.clientX,e.clientY)
}
</script>
<template>
  <button type="button" class="ink-sticky" :class="{ moving: drag, preview: item.id==='preview' }"
    :style="{ top:position+'px', right:'clamp(0px,'+right+'px,max(0px,100% - 164px))', '--tone':item.color }"
    title="拖动移动，点击编辑便利贴" @pointerdown.stop="start" @pointermove="update"
    @pointerup.stop="finish" @lostpointercapture="drag=undefined" @click.stop.prevent="open" @mouseup.stop>
    <span>便利贴</span>{{ item.note || '写下想法…' }}
  </button>
</template>
<style scoped>
.ink-sticky {
  position:absolute; z-index:4; width:min(164px,100%); box-sizing:border-box;
  max-height:142px; overflow:auto; border:0; padding:9px 12px 13px;
  background:color-mix(in srgb,var(--tone) 17%,#fffbea); color:#403823;
  border-top:3px solid var(--tone); border-radius:2px 2px 10px 2px;
  box-shadow:0 3px 10px #24170921; text-align:left; font:13px/1.5 var(--ui-font);
  white-space:pre-wrap; overflow-wrap:anywhere; cursor:grab; touch-action:none; user-select:none;
}
.ink-sticky span { display:block; margin-bottom:4px; font-size:11px; font-weight:600; opacity:.7 }
.ink-sticky:hover,.ink-sticky:focus-visible,.moving { z-index:6 }
.moving { cursor:grabbing }
.preview { pointer-events:none; opacity:.75 }
</style>
