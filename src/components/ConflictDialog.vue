<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef } from 'vue'
import { Button } from 'ant-design-vue'
import AppModal from './AppModal.vue'
import { conflictParts, type ConflictPart } from '../conflictDiff'
import { saveMarkdownFile } from '../fileService'
import { preserveLineEndings } from '../editorInput'

const props = defineProps<{ title: string; draft: string; read: () => Promise<string> }>()
const emit = defineEmits<{ close: []; saved: [path: string] }>()
const parts = shallowRef<ConflictPart[]>([])
const selected = ref(new Set<number>())
const busy = ref(false)
const error = ref('')
const loaded = ref(false)
const count = computed(() => parts.value.filter(part => part.changed).length)
const grid = ref<HTMLElement>()
const current = ref(0)
function jump(index: number) {
  if (!count.value) return
  current.value = (index + count.value) % count.value
  const block = grid.value?.querySelectorAll('button[aria-pressed=true]')[current.value]
  block?.scrollIntoView?.({ block: 'center' })
}
let disk = ''
async function refresh() {
  busy.value = true
  loaded.value = false
  error.value = ''
  try {
    disk = await props.read()
    parts.value = conflictParts(disk, props.draft)
    selected.value.clear()
    loaded.value = true
    await nextTick()
    jump(0)
  } catch (e) { error.value = '无法读取原文件，请检查文件路径和权限。' + String(e) }
  finally { busy.value = false }
}
onMounted(refresh)

async function save() {
  busy.value = true
  error.value = ''
  try {
    if (await props.read() !== disk) {
      error.value = '原文件再次发生变化，请刷新对比后重新选择。'
      return
    }
    const result = parts.value.map((part, index) => selected.value.has(index) ? part.disk : part.draft).join('')
    const path = await saveMarkdownFile(preserveLineEndings(result, props.draft), props.title + '-合并副本', true)
    if (path) emit('saved', path)
  } catch (e) { error.value = '未能保存副本，请检查原文件并选择一个新文件名。' + String(e) }
  finally { busy.value = false }
}
</script>

<template>
  <AppModal open :width="980" :title="'查看差异 · ' + title" :mask-closable="false" @cancel="emit('close')">
    <div v-if="loaded && count" class="conflict-tools">
      <span>默认采用草稿，点击两侧选择要保留的内容。</span>
      <Button size="small" @click="jump(current - 1)">上一处</Button>
      <span role="status">{{ current + 1 }} / {{ count }}</span>
      <Button size="small" @click="jump(current + 1)">下一处</Button>
    </div>
    <p v-else-if="loaded">两份内容一致（忽略换行格式）。</p>
    <p v-else-if="busy" role="status">正在读取原文件…</p>
    <div v-if="loaded" ref="grid" class="conflict-grid">
      <strong>原文件</strong><strong>当前草稿</strong>
      <template v-for="(part, i) in parts" :key="i">
        <template v-if="part.changed">
          <button type="button" :aria-pressed="selected.has(i)" @click="selected.add(i)"><b>{{ selected.has(i) ? '✓ 已选原文' : '采用原文' }}</b>{{ part.disk || '（此处无内容）' }}</button>
          <button type="button" :aria-pressed="!selected.has(i)" @click="selected.delete(i)"><b>{{ selected.has(i) ? '采用草稿' : '✓ 已选草稿' }}</b>{{ part.draft || '（此处无内容）' }}</button>
        </template>
        <template v-else><div>{{ part.disk }}</div><div>{{ part.draft }}</div></template>
      </template>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <template #footer>
      <small>仅新建副本，原文件和草稿保持不变。</small>
      <Button :disabled="busy" @click="refresh">刷新对比</Button>
      <Button @click="emit('close')">返回编辑</Button>
      <Button type="primary" :disabled="busy || !loaded" @click="save">另存合并副本</Button>
    </template>
  </AppModal>
</template>

<style scoped>
.conflict-tools { display:flex; gap:8px; align-items:center; flex-wrap:wrap; margin-bottom:12px; }
.conflict-tools span:first-child { margin-right:auto; }
.conflict-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); max-height:58vh; overflow:auto; border:1px solid var(--border); border-radius:8px; }
.conflict-grid > * { padding:8px 12px; white-space:pre-wrap; overflow-wrap:anywhere; text-align:left; color:var(--ink); font:13px/1.6 monospace; border:1px solid transparent; }
.conflict-grid > :nth-child(odd) { border-right-color:var(--border); }
.conflict-grid strong { position:sticky; top:0; background:var(--surface-raised); font-weight:600; border-bottom-color:var(--border); }
.conflict-grid button { background:rgba(206,148,54,.10); cursor:pointer; }
.conflict-grid button[aria-pressed=true] { background:rgba(55,154,116,.13); border-color:#52937e; }
.conflict-grid b { display:block; margin-bottom:4px; font:600 12px var(--ui-font); }
small { margin-right:auto; align-self:center; color:var(--muted); }
</style>
