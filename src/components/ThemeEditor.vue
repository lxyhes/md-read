<script setup lang="ts">
import { ref, watch } from 'vue'
import Input from './AppInput.vue'
import Textarea from './AppTextarea.vue'
import type { MoyueTheme } from '../types'
import AppIcon from './AppIcon.vue'
import { submitOnEnter } from '../submitOnEnter'

const props = defineProps<{ modelValue: MoyueTheme }>()
const emit = defineEmits<{
  'update:modelValue': [theme: MoyueTheme]
  preview: [theme: MoyueTheme]
  apply: [theme: MoyueTheme]
}>()

const draft = ref<MoyueTheme>(clone(props.modelValue))
const section = ref<'base' | 'color' | 'component'>('base')

function clone(theme: MoyueTheme): MoyueTheme {
  return JSON.parse(JSON.stringify(theme)) as MoyueTheme
}

watch(() => props.modelValue, (value) => {
  if (JSON.stringify(value) !== JSON.stringify(draft.value)) draft.value = clone(value)
}, { deep: true })
watch(draft, (value) => {
  const snapshot = clone(value)
  emit('update:modelValue', snapshot)
  emit('preview', snapshot)
}, { deep: true, immediate: true })

function preview() { emit('preview', clone(draft.value)) }
function apply() { emit('apply', clone(draft.value)) }
</script>

<template>
  <div class="theme-editor">
    <div class="editor-head">
      <div>
        <span class="section-kicker">主题编辑</span>
        <h2>{{ draft.manifest.name }}</h2>
        <small class="editor-subtitle">{{ draft.manifest.description || '调整主题颜色与组件样式。' }}</small>
      </div>
      <div class="toolbar-actions">
        <button class="ghost-button" type="button" @click="preview"><AppIcon name="eye" :size="14" />预览</button>
        <button class="primary-button" type="button" @click="apply"><AppIcon name="check" :size="14" />应用主题</button>
      </div>
    </div>

    <nav class="editor-section-nav" aria-label="主题编辑分区">
      <button :class="{ active: section === 'base' }" type="button" @click="section = 'base'"><span><AppIcon name="info" :size="14" /></span>基础信息</button>
      <button :class="{ active: section === 'color' }" type="button" @click="section = 'color'"><span><AppIcon name="palette" :size="14" /></span>颜色变量</button>
      <button :class="{ active: section === 'component' }" type="button" @click="section = 'component'"><span><AppIcon name="components" :size="14" /></span>组件样式</button>
    </nav>

    <div class="editor-fields">
      <template v-if="section === 'base'">
        <label>主题名称<Input v-model="draft.manifest.name" @keydown.enter="submitOnEnter($event, apply)" /></label>
        <label>主题作者<Input v-model="draft.manifest.author" @keydown.enter="submitOnEnter($event, apply)" /></label>
        <label class="field-wide">主题描述<Textarea v-model="draft.manifest.description" :textarea-attrs="{ rows: 3 }" /></label>
      </template>
      <template v-else-if="section === 'color'">
        <label>主色<input v-model="draft.tokens.color.accent" type="color" /></label>
        <label>应用背景<input v-model="draft.tokens.color.appBackground" type="color" /></label>
        <label>阅读表面<input v-model="draft.tokens.color.surface" type="color" /></label>
        <label>正文色<input v-model="draft.tokens.color.text" type="color" /></label>
        <label>代码背景<input v-model="draft.tokens.color.codeBackground" type="color" /></label>
      </template>
      <template v-else>
        <div class="editor-note"><strong>统一阅读排版</strong><span>主题提供配色和装饰。阅读宽度、正文字体、字号和行距由阅读偏好控制。</span></div>
      </template>
    </div>

    <div class="theme-preview" :class="`theme-preview-${draft.manifest.id}`" :style="{ fontFamily: 'var(--reader-font)', backgroundColor: draft.tokens.color.surfaceRaised, color: draft.tokens.color.text, '--preview-accent': draft.tokens.color.accent, '--preview-border': draft.tokens.color.border, '--preview-code': draft.tokens.color.codeBackground }">
      <span class="section-kicker">预览</span>
      <template v-if="draft.manifest.id === 'sketch-notebook'">
        <h4>一页学完一个概念</h4>
        <p class="notebook-preview-label"><strong>目标：</strong></p>
        <ul class="notebook-preview-list">
          <li>用自己的话写下<mark>最重要的结论</mark>。</li>
          <li>记下一个可以动手验证的例子。</li>
        </ul>
        <h5>回顾时再问自己</h5>
        <blockquote>换个场景，这条结论还成立吗？</blockquote>
      </template>
      <template v-else>
        <h3>正文预览</h3>
        <p>文字应该先被读见，主题才在纸面与行间慢慢显现。</p>
        <blockquote>留白不是空缺，而是让一句话停下来的地方。</blockquote>
        <code>const focus = region =&gt; reader.enter(focus)</code>
      </template>
    </div>
  </div>
</template>
