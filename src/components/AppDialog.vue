<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { Button } from 'ant-design-vue'
import Input from './AppInput.vue'
import AppModal from './AppModal.vue'
import { activeAppDialog, resolveAppDialog } from '../appDialog'
import { submitOnEnter } from '../submitOnEnter'

const promptValue = ref('')
const promptInput = ref<InstanceType<typeof Input> | null>(null)

watch(activeAppDialog, async (dialog) => {
  promptValue.value = dialog?.kind === 'prompt' ? dialog.defaultValue : ''
  await nextTick()
  if (activeAppDialog.value !== dialog) return
  if (dialog?.kind === 'prompt') {
    promptInput.value?.focus()
    if (dialog.selectionEnd !== undefined) promptInput.value?.setSelectionRange(0, dialog.selectionEnd)
  }
}, { flush: 'post' })

function cancelDialog() {
  const kind = activeAppDialog.value?.kind
  resolveAppDialog(kind === 'prompt' || kind === 'choice' ? null : false)
}

function submitDialog() {
  const dialog = activeAppDialog.value
  resolveAppDialog(dialog?.kind === 'prompt' ? promptValue.value : true)
}

function chooseOption(key: string) {
  resolveAppDialog(key)
}
</script>

<template>
  <AppModal
    :open="Boolean(activeAppDialog)"
    :title="activeAppDialog?.title"
    :ok-text="activeAppDialog?.kind === 'choice' ? '' : (activeAppDialog?.confirmLabel || '确定')"
    :ok-button-props="{ danger: activeAppDialog?.kind === 'confirm' && !!activeAppDialog.destructive }"
    :enter-action="activeAppDialog?.kind === 'confirm' && !activeAppDialog.destructive ? submitDialog : undefined"
    :mask-closable="true"
    :keyboard="true"
    :closable="true"
    @cancel="cancelDialog"
    @ok="submitDialog"
  >
    <span class="section-kicker">{{ activeAppDialog?.kind === 'prompt' ? '输入内容' : '确认操作' }}</span>
    <p v-if="activeAppDialog?.description" class="app-dialog-description">{{ activeAppDialog.description }}</p>
    <label v-if="activeAppDialog?.kind === 'prompt'" class="setting-input app-dialog-input">
      {{ activeAppDialog.inputLabel || '内容' }}
      <Input ref="promptInput" v-model="promptValue" allow-clear @keydown.enter="activeAppDialog?.kind === 'prompt' && submitOnEnter($event, submitDialog)" />
    </label>
    <template v-if="activeAppDialog?.kind === 'choice'" #footer>
      <div class="app-dialog-choices">
        <Button v-for="choice in activeAppDialog.choices" :key="choice.key" :type="choice.primary ? 'primary' : 'default'" @click="chooseOption(choice.key)">{{ choice.label }}</Button>
      </div>
    </template>
  </AppModal>
</template>

<style scoped>
.app-dialog-choices {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
