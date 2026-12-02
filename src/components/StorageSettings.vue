<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { domesticAiWebModels, type AiWebModel } from '../aiWebModels'
import { confirmAppAction } from '../appDialog'
import { compactDatabase, inspectDatabaseStorage } from '../persistence'
import Button from './AppButton.vue'

type WebStorage = { bytes: number; inUse: boolean }
type SiteUsage = { model: AiWebModel; usage?: WebStorage | null; error?: string }

const props = defineProps<{ clearIndex: () => Promise<void> }>()
const desktop = isTauri()
const database = ref<Awaited<ReturnType<typeof inspectDatabaseStorage>>>(null)
const sites = ref<SiteUsage[]>([])
const visibleSites = computed(() => sites.value.filter(({ usage, error }) => error || usage?.inUse || usage?.bytes))
const siteManagementAvailable = computed(() => sites.value.some(({ usage, error }) => usage || error))
const busy = ref(false)
const result = ref('')
const databaseError = ref('')

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

function siteStorage(model: AiWebModel, clear = false) {
  return invoke<WebStorage | null>('ai_web_storage', { session: model.id, clear })
}

async function refresh() {
  const [db, web] = await Promise.allSettled([
    inspectDatabaseStorage(),
    Promise.all(domesticAiWebModels.map(async (model): Promise<SiteUsage> => {
      try { return { model, usage: await siteStorage(model) } }
      catch (error) { return { model, error: String(error) } }
    })),
  ])
  if (db.status === 'fulfilled') {
    database.value = db.value
    databaseError.value = ''
  } else {
    database.value = null
    databaseError.value = String(db.reason)
  }
  if (web.status === 'fulfilled') sites.value = web.value
}

async function manage(operation: 'refresh' | 'index' | 'database' | AiWebModel) {
  if (busy.value) return
  busy.value = true
  result.value = ''
  try {
    if (operation === 'index') {
      if (!await confirmAppAction({
        title: '清理知识库索引？',
        description: '会清除可重建的语义索引。下次使用知识库时可能需要重新生成索引。',
        confirmLabel: '清理索引',
        destructive: true,
      })) return
      await props.clearIndex()
      result.value = '语义索引已清理。可整理数据库释放空闲空间。'
    } else if (operation === 'database') {
      const previous = database.value?.databaseBytes ?? 0
      await compactDatabase()
      await refresh()
      const freed = Math.max(0, previous - (database.value?.databaseBytes ?? previous))
      result.value = `数据库已整理，文件大小减少 ${formatBytes(freed)}。`
      return
    } else if (typeof operation === 'object') {
      if (!await confirmAppAction({
        title: `清除 ${operation.name} 的本地网页数据？`,
        description: '会清除这个服务的缓存、登录会话和本地网页数据。下次打开需要重新登录，网页里仅保存在本机的草稿也会丢失。',
        confirmLabel: '清除网页数据',
        destructive: true,
      })) return
      await siteStorage(operation, true)
      result.value = `${operation.name} 的本地网页数据已清除。`
    }
    await refresh()
  } catch (error) {
    result.value = `操作未完成。${String(error)}`
    await refresh()
  } finally {
    busy.value = false
  }
}

onMounted(() => { if (desktop) void manage('refresh') })
</script>

<template>
  <section class="settings-card settings-card-wide storage-settings" aria-labelledby="storage-heading">
    <div class="storage-header">
      <div>
        <h2 id="storage-heading">存储管理</h2>
        <p class="muted-copy">查看墨阅本地占用，按项清理。文档、笔记、编辑草稿和设置都会保留。</p>
      </div>
      <Button v-if="desktop" type="secondary" :loading="busy" @click="manage('refresh')">刷新占用</Button>
    </div>
    <p v-if="!desktop" class="muted-copy">请在墨阅桌面端管理本地存储。</p>
    <template v-else>
      <p v-if="result" class="storage-status" role="status">{{ result }}</p>
      <p v-if="databaseError" class="muted-copy" role="alert">无法读取数据库占用。{{ databaseError }}</p>
      <div class="storage-row">
        <div>
          <strong>语义索引缓存</strong>
          <small>由知识库文档生成，下次检索时可重建。</small>
        </div>
        <span class="storage-size">{{ database ? `${database.indexCount} 份 · 约 ${formatBytes(database.indexBytes)}` : '—' }}</span>
        <Button type="secondary" :disabled="busy || !database?.indexCount" @click="manage('index')">清理索引</Button>
      </div>
      <div class="storage-row">
        <div>
          <strong>本地数据库</strong>
          <small>整理 SQLite 空闲页，保留现有数据。</small>
        </div>
        <span class="storage-size">{{ database ? formatBytes(database.databaseBytes) : '—' }}<small v-if="database">空闲 {{ formatBytes(database.freeBytes) }}</small></span>
        <Button type="secondary" :disabled="busy || !database" @click="manage('database')">整理数据库</Button>
      </div>
      <div class="storage-web">
        <h3>内嵌 AI 网页数据</h3>
        <p class="muted-copy">清除单个服务的数据会退出该服务。已打开过的服务，重启墨阅后可清理。</p>
        <p v-if="!sites.length && busy" class="muted-copy">正在读取网页数据占用…</p>
        <p v-else-if="!siteManagementAvailable" class="muted-copy">当前系统暂不支持从墨阅清除网页数据。</p>
        <p v-else-if="!visibleSites.length" class="muted-copy">暂无可清理的 AI 网页数据。</p>
        <div v-for="{ model, usage, error } in visibleSites" :key="model.id" class="storage-row">
          <div class="storage-site">
            <img :src="model.logo" width="22" height="22" alt="" />
            <div><strong>{{ model.name }}</strong><small v-if="error">{{ error }}</small><small v-else-if="usage?.inUse">重启后可清理</small></div>
          </div>
          <span class="storage-size">{{ usage ? formatBytes(usage.bytes) : '—' }}</span>
          <Button type="secondary" status="danger" :disabled="busy || !usage?.bytes || usage.inUse" @click="manage(model)">清除数据</Button>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.storage-header, .storage-site {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.storage-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(90px, auto) 104px;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  border-top: 1px solid var(--border);
  font: 13px/1.5 var(--ui-font);
}

.storage-row small {
  display: block;
  color: var(--muted);
  overflow-wrap: anywhere;
}

.storage-size {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.storage-web {
  margin-top: 16px;
}

.storage-web h3 {
  margin: 0 0 6px;
  font: 600 14px/1.5 var(--ui-font);
}

.storage-site {
  justify-content: flex-start;
}

.storage-site img {
  flex: none;
  object-fit: contain;
}

.storage-status {
  padding: 8px 12px;
  border-radius: 6px;
  background: var(--accent-soft);
}

@media (max-width: 520px) {
  .storage-row { grid-template-columns: minmax(0, 1fr) auto; }
  .storage-row > :first-child { grid-column: 1 / -1; }
  .storage-size { text-align: left; }
}
</style>
