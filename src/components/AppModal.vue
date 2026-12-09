<script setup lang="ts">
import { Modal } from 'ant-design-vue'
import { submitDialogOnEnter } from '../submitOnEnter'

const props = defineProps<{ open: boolean; wrapClassName?: string; enterAction?: () => void }>()

function onKeydown(event: KeyboardEvent) {
  if (props.open && props.enterAction) submitDialogOnEnter(event, props.enterAction)
}
</script>

<template>
  <Modal :open="open" :wrap-class-name="[wrapClassName, 'app-dialog-wrap'].filter(Boolean).join(' ')"
    :wrap-props="{ onKeydownCapture: onKeydown }">
    <slot />
    <template v-if="$slots.footer" #footer><slot name="footer" /></template>
  </Modal>
</template>

<style>
/* Keep confirmation dialogs visible when the desktop WebView drops Ant's runtime styles. */
.ant-modal-root:has(> .app-dialog-wrap) > .ant-modal-mask,
.app-dialog-wrap {
  position: fixed;
  inset: 0;
  z-index: 1000;
}
.ant-modal-root:has(> .app-dialog-wrap) > .ant-modal-mask {
  background: rgb(0 0 0 / 45%);
}
.app-dialog-wrap {
  display: flex;
  overflow: auto;
  padding: 16px;
}
.app-dialog-wrap .ant-modal {
  position: relative;
  top: auto;
  max-width: 100%;
  margin: auto;
  padding: 0;
}
.app-dialog-wrap .ant-modal-content {
  position: relative;
  padding: 20px 24px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface-raised);
  color: var(--ink);
  box-shadow: 0 24px 64px rgb(0 0 0 / 24%);
  font: 14px/1.5 var(--ui-font);
}
.app-dialog-wrap .ant-modal-close {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 32px;
  height: 32px;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
}
.app-dialog-wrap .ant-modal-title {
  margin-bottom: 12px;
  padding-inline-end: 30px;
  color: var(--ink);
  font: 600 16px/1.5 var(--ui-font);
}
.app-dialog-wrap .ant-modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
.app-dialog-wrap .ant-modal-footer .ant-btn {
  margin: 0;
  padding-inline: 14px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
}
.app-dialog-wrap .ant-modal-footer .ant-btn-primary {
  border-color: transparent;
  background: var(--accent);
  color: var(--app-bg);
}
.app-dialog-wrap .ant-modal-footer .ant-btn-dangerous {
  background: #a63d3d;
  color: #fff;
}
.app-dialog-wrap .ant-btn:focus-visible,
.app-dialog-wrap .ant-modal-close:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
</style>
