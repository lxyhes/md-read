import { computed, reactive, shallowRef, watch } from 'vue'
import { hasSaveConflict, readEditorDraft, removeEditorDraft, saveEditorDraft } from './editorDrafts'
import { preserveLineEndings } from './editorInput'
import type { ReaderDocument } from './types'

interface ComparisonSession {
  document: ReaderDocument
  source: string
  baseline: string
  conflict: boolean
  backupError: string
  backedUpSource?: string
  saveError: string
  saving: Promise<boolean> | null
}

export function useComparisonEditor(
  readSource: (document: ReaderDocument) => Promise<string>,
  writeSource: (document: ReaderDocument, source: string, baseline: string) => Promise<void>,
) {
  const session = shallowRef<ComparisonSession>()
  const opening = shallowRef(false)
  const sourceForSave = (draft: ComparisonSession) => preserveLineEndings(draft.source, draft.baseline)
  const dirty = computed(() => !!session.value && sourceForSave(session.value) !== session.value.baseline)
  let request = 0
  let backupTimer: number | undefined

  async function backup(draft = session.value) {
    window.clearTimeout(backupTimer)
    backupTimer = undefined
    if (!draft) return true
    const { path } = draft.document
    const source = sourceForSave(draft)
    try {
      if (source === draft.baseline) await removeEditorDraft(path)
      else await saveEditorDraft({ path, source, baseSource: draft.baseline, updatedAt: Date.now() })
      draft.backupError = ''
      draft.backedUpSource = source
      return true
    } catch {
      draft.backupError = '草稿备份失败，请先保存或另存草稿副本'
      return false
    }
  }

  watch(() => session.value?.source, () => {
    window.clearTimeout(backupTimer)
    if (session.value) backupTimer = window.setTimeout(() => { void backup() }, 120)
  })

  async function open(document: ReaderDocument, isStillVisible: () => boolean) {
    if (opening.value || session.value) return
    const ticket = ++request
    opening.value = true
    try {
      const source = await readSource(document)
      const recovered = await readEditorDraft(document.path)
      if (ticket !== request || !isStillVisible()) return
      session.value = reactive({
        document,
        source: recovered?.source ?? source,
        baseline: recovered?.baseSource ?? source,
        conflict: !!recovered && hasSaveConflict(recovered.baseSource, source, recovered.source),
        backupError: '',
        saveError: '',
        saving: null,
      })
    } finally {
      if (ticket === request) opening.value = false
    }
  }

  function save() {
    const draft = session.value
    if (!draft || draft.saving) return draft?.saving
    const source = sourceForSave(draft)
    draft.saveError = ''
    draft.saving = (async () => {
      try {
        await writeSource(draft.document, source, draft.baseline)
        draft.baseline = source
        draft.conflict = false
        await backup(draft)
        return true
      } catch (error) {
        if (String(error).includes('其他程序修改')) draft.conflict = true
        draft.saveError = `Markdown 保存失败：${String(error)}`
        await backup(draft)
        return false
      } finally {
        draft.saving = null
      }
    })()
    return draft.saving
  }

  async function close() {
    request++
    opening.value = false
    const draft = session.value
    while (draft && session.value === draft) {
      if (draft.saving) {
        if (!(await draft.saving)) return false
        continue
      }
      const source = sourceForSave(draft)
      const baseline = draft.baseline
      if (!(await backup(draft))) return false
      if (draft.saving || source !== sourceForSave(draft) || baseline !== draft.baseline) continue
      if (session.value === draft) session.value = undefined
    }
    return true
  }

  function checkDiskSource(source: string) {
    const draft = session.value
    if (!draft) return false
    draft.conflict = hasSaveConflict(draft.baseline, source, sourceForSave(draft))
    return draft.conflict
  }

  return { session, opening, dirty, open, save, close, backup, checkDiskSource }
}
