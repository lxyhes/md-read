<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { Annotation } from '../types'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ item: Annotation; top: number; existing: boolean }>()
const emit = defineEmits<{ save: [text: string]; close: []; remove: [] }>()
const label = props.item.ink?.kind === 'sticky' ? '便利贴' : '页边批注'
const text = ref(props.item.note)
const input = ref<HTMLTextAreaElement>()
function save() {
  if (text.value.trim()) emit('save',text.value.trim())
}
function keyboard(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'Escape') emit('close')
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') save()
}
onMounted(() => input.value?.focus({ preventScroll:true }))
</script>
<template>
  <aside role="dialog" :aria-label="label" class="margin-note" :style="{ '--tone': item.color, '--line': top+'px' }"
    @keydown.stop="keyboard" @pointerdown.stop>
    <header><i/>{{ label }}<button type="button" title="取消 (Esc)" :aria-label="'取消'+label" @click="emit('close')"><AppIcon name="close" :size="14"/></button></header>
    <blockquote>{{ item.selectedText }}</blockquote>
    <textarea ref="input" v-model="text" aria-label="批注内容" placeholder="写下此刻的想法…" rows="4"/>
    <footer>
      <button v-if="existing" :aria-label="'删除'+label" :title="'删除'+label" @click="emit('remove')"><AppIcon name="trash" :size="14"/></button>
      <button type="button" class="save" title="Ctrl / ⌘ + Enter" :disabled="!text.trim()" @click="save">{{ item.ink?.kind === 'sticky' ? '保存便利贴' : '保存批注' }}</button>
    </footer>
  </aside>
</template>
<style scoped>
.margin-note { position:absolute; z-index:14; right:18px; width:min(288px,calc(100% - 36px)); top:clamp(8px,calc(var(--line) - 32px),max(8px,100% - 282px)); max-height:calc(100% - 16px); overflow:auto; padding:15px; background:color-mix(in srgb,var(--tone) 4%,var(--surface-raised)); color:var(--ink); border:1px solid color-mix(in srgb,var(--tone) 22%,var(--border)); border-radius:15px; box-shadow:0 8px 30px #111a2421; font:13px var(--ui-font) }
header,footer { display:flex; align-items:center; gap:7px; font-weight:600 }
i { background:var(--tone); width:8px; height:8px; border-radius:50% }
button { display:grid; place-items:center; color:var(--muted); width:26px; height:26px; background:none; border:0; cursor:pointer; border-radius:7px }
button:hover { color:var(--ink); background:var(--accent-soft) }
header button,.save { margin-left:auto }
blockquote { border-left:2px solid var(--tone); margin:10px 0; padding:0 10px; color:var(--muted); font:12px/1.6 var(--ui-font); overflow-wrap:anywhere; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden }
textarea { background:none; color:var(--ink); border:0; outline:none; width:100%; resize:none; font:14px/1.65 var(--ui-font); padding:3px 0 }
.save { padding:0 13px; width:auto; height:30px; background:var(--ink); color:var(--surface-raised); font-size:12px }
.save:disabled { opacity:.35; cursor:default }
@media(prefers-reduced-motion:no-preference) { .margin-note { animation:note-in .16s ease-out } @keyframes note-in { from { opacity:0; transform:translateX(6px) } } }
@media print { .margin-note { display:none } }
</style>
