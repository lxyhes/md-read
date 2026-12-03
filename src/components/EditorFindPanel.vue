<script setup lang="ts">
import { ref } from 'vue'
import { Checkbox } from 'ant-design-vue'
import Button from './AppButton.vue'
import Input from './AppInput.vue'
import type { EditorFindOptions } from '../editorFind'

defineProps<{ index: number; count: number; error: string; scoped: boolean }>()
const query = defineModel<string>('query', { required: true })
const replacement = defineModel<string>('replacement', { required: true })
const options = defineModel<Omit<EditorFindOptions, 'scope'>>('options', { required: true })
const emit = defineEmits<{ close: []; navigate: [direction: -1 | 1]; replace: [all: boolean]; 'toggle-scope': [] }>()
const input = ref<InstanceType<typeof Input>>()
defineExpose({ focus: () => input.value?.focus(), select: () => input.value?.select() })
</script>

<template>
  <section class="editor-find-panel" aria-label="草稿查找替换" @keydown.esc.prevent.stop="emit('close')">
    <div class="editor-find-row">
      <Input ref="input" v-model="query" aria-label="查找草稿内容" placeholder="查找当前草稿…" :aria-invalid="!!error"
        @keydown.enter.prevent="emit('navigate', $event.shiftKey ? -1 : 1)" />
      <span aria-live="polite">{{ index + 1 }} / {{ count }}</span>
      <Button class="editor-tool-button" type="secondary" :disabled="!count" title="上一个（Shift+F3）" @click="emit('navigate', -1)">上一个</Button>
      <Button class="editor-tool-button" type="secondary" :disabled="!count" title="下一个（F3）" @click="emit('navigate', 1)">下一个</Button>
      <Button class="editor-tool-button" type="secondary" aria-label="关闭草稿查找" @click="emit('close')">关闭</Button>
    </div>
    <div class="editor-find-row">
      <Input v-model="replacement" aria-label="草稿替换内容" placeholder="替换为…（留空则删除匹配）" @keydown.enter.prevent="emit('replace', false)" />
      <Button class="editor-tool-button" type="secondary" :disabled="!count" @click="emit('replace', false)">替换一处</Button>
      <Button class="editor-tool-button" type="secondary" :disabled="!count" @click="emit('replace', true)">全部替换</Button>
    </div>
    <div class="editor-find-options">
      <Checkbox v-model:checked="options.caseSensitive">区分大小写</Checkbox>
      <Checkbox v-model:checked="options.wholeWord">整词</Checkbox>
      <Checkbox v-model:checked="options.regex">正则</Checkbox>
      <Button class="editor-tool-button" type="secondary" :aria-pressed="scoped" @click="emit('toggle-scope')">{{ scoped ? '取消选区范围' : '仅在选区查找' }}</Button>
      <small>替换内容会写入当前草稿</small>
    </div>
    <p v-if="error" role="alert" class="search-error">{{ error }}</p>
  </section>
</template>
