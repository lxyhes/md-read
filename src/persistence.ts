import type { Annotation, DocumentRecord, ReaderDocument, ReadingProgress } from './types'
import type { KnowledgeActivity, KnowledgeConversation } from './knowledgeConversations'
import { isTauri as tauriIsTauri } from '@tauri-apps/api/core'

const isTauri = () => tauriIsTauri()
const SNAPSHOT_INDEX_KEY = 'moyue:documents:index'
const LEGACY_SNAPSHOT_KEY = 'moyue:documents:full'
const snapshotKey = (documentId: string) => `moyue:document-snapshot:${documentId}`
const BROWSER_SNAPSHOT_DB = 'moyue-reader'
const BROWSER_SNAPSHOT_STORE = 'document-snapshots'
const BROWSER_KNOWLEDGE_STORE = 'knowledge-conversations'
const BROWSER_APP_DATA_STORE = 'app-data'
const KNOWLEDGE_CONVERSATIONS_KEY = 'moyue:knowledge-conversations'
const KNOWLEDGE_ACTIVITY_KEY = 'moyue:knowledge-activity'
type DatabaseConnection = Awaited<ReturnType<typeof import('@tauri-apps/plugin-sql')['default']['load']>>
let database: DatabaseConnection | null = null
let databasePromise: Promise<DatabaseConnection | null> | null = null
let browserSnapshotDatabase: Promise<IDBDatabase | null> | null = null

function openBrowserSnapshotDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return browserSnapshotDatabase ??= new Promise((resolve) => {
    try {
      const request = indexedDB.open(BROWSER_SNAPSHOT_DB, 3)
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(BROWSER_SNAPSHOT_STORE)) request.result.createObjectStore(BROWSER_SNAPSHOT_STORE, { keyPath: 'id' })
        if (!request.result.objectStoreNames.contains(BROWSER_KNOWLEDGE_STORE)) request.result.createObjectStore(BROWSER_KNOWLEDGE_STORE, { keyPath: 'id' })
        if (!request.result.objectStoreNames.contains(BROWSER_APP_DATA_STORE)) request.result.createObjectStore(BROWSER_APP_DATA_STORE, { keyPath: 'key' })
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

function browserSnapshotRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('browser snapshot storage failed'))
  })
}

async function readBrowserSnapshots(): Promise<ReaderDocument[]> {
  const database = await openBrowserSnapshotDatabase()
  if (!database) return []
  try {
    return await browserSnapshotRequest<ReaderDocument[]>(database.transaction(BROWSER_SNAPSHOT_STORE, 'readonly').objectStore(BROWSER_SNAPSHOT_STORE).getAll())
  } catch {
    return []
  }
}

async function writeBrowserSnapshot(document: ReaderDocument): Promise<boolean> {
  const database = await openBrowserSnapshotDatabase()
  if (!database) return false
  try {
    await browserSnapshotRequest(database.transaction(BROWSER_SNAPSHOT_STORE, 'readwrite').objectStore(BROWSER_SNAPSHOT_STORE).put(document))
    return true
  } catch {
    return false
  }
}

async function deleteBrowserSnapshot(documentId: string): Promise<void> {
  const database = await openBrowserSnapshotDatabase()
  if (!database) return
  try { await browserSnapshotRequest(database.transaction(BROWSER_SNAPSHOT_STORE, 'readwrite').objectStore(BROWSER_SNAPSHOT_STORE).delete(documentId)) }
  catch { /* Local storage cleanup below remains best effort. */ }
}

async function readBrowserKnowledgeConversations(): Promise<KnowledgeConversation[]> {
  const database = await openBrowserSnapshotDatabase()
  if (!database) return []
  try {
    const values = await browserSnapshotRequest<unknown[]>(database.transaction(BROWSER_KNOWLEDGE_STORE, 'readonly').objectStore(BROWSER_KNOWLEDGE_STORE).getAll())
    return validKnowledgeConversations(values)
  } catch { return [] }
}

async function writeBrowserKnowledgeConversation(conversation: KnowledgeConversation): Promise<boolean> {
  const database = await openBrowserSnapshotDatabase()
  if (!database) return false
  try {
    await browserSnapshotRequest(database.transaction(BROWSER_KNOWLEDGE_STORE, 'readwrite').objectStore(BROWSER_KNOWLEDGE_STORE).put(conversation))
    return true
  } catch { return false }
}

async function deleteBrowserKnowledgeConversation(conversationId: string): Promise<boolean> {
  const database = await openBrowserSnapshotDatabase()
  if (!database) return false
  try {
    await browserSnapshotRequest(database.transaction(BROWSER_KNOWLEDGE_STORE, 'readwrite').objectStore(BROWSER_KNOWLEDGE_STORE).delete(conversationId))
    return true
  } catch { return false }
}

async function getDatabase() {
  if (!isTauri()) return null
  if (database) return database
  return databasePromise ??= (async () => {
    const { default: Database } = await import('@tauri-apps/plugin-sql')
    const connection = await Database.load('sqlite:moyue.db')
    await connection.execute(`CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY, path TEXT NOT NULL, title TEXT NOT NULL, source_hash TEXT NOT NULL, source TEXT, updated_at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS progress (document_id TEXT PRIMARY KEY, region_id TEXT, heading_id TEXT, scroll_percent REAL NOT NULL, reading_time INTEGER NOT NULL, updated_at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS annotations (id TEXT PRIMARY KEY, document_id TEXT NOT NULL, region_id TEXT NOT NULL, selected_text TEXT NOT NULL, color TEXT NOT NULL, note TEXT NOT NULL, created_at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS knowledge_conversations (id TEXT PRIMARY KEY, title TEXT NOT NULL, source_ids TEXT NOT NULL, messages TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS knowledge_activity (day TEXT PRIMARY KEY, answer_count INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS app_data (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);`)
    await connection.execute('CREATE TABLE IF NOT EXISTS knowledge_embeddings (document_id TEXT PRIMARY KEY, source_hash TEXT NOT NULL, model_digest TEXT NOT NULL, index_version TEXT NOT NULL, vectors TEXT NOT NULL)')
    database = connection
    return connection
  })().catch((error: unknown) => {
    databasePromise = null
    throw error
  })
}

function readJson<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? JSON.stringify(fallback)) as T } catch { return fallback }
}

function writeJson(key: string, value: unknown) { localStorage.setItem(key, JSON.stringify(value)) }

export async function loadAppSetting<T>(key: string): Promise<T | null> {
  const local = readJson<T | null>(key, null)
  const database = await getDatabase()
  if (!database) return local
  const rows = await database.select<Array<{ value: string }>>('SELECT value FROM app_settings WHERE key = ?', [key])
  if (rows[0]?.value) {
    try { return JSON.parse(rows[0].value) as T } catch { return local }
  }
  if (local !== null) await database.execute('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [key, JSON.stringify(local)])
  return local
}

export async function saveAppSetting(key: string, value: unknown): Promise<void> {
  const serialized = JSON.stringify(value)
  const database = await getDatabase()
  if (!database) {
    localStorage.setItem(key, serialized)
    return
  }
  await database.execute('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [key, serialized])
  try { localStorage.setItem(key, serialized) } catch { /* SQLite remains authoritative when WebView storage is full. */ }
}

async function readBrowserAppData(key: string): Promise<string | null> {
  const database = await openBrowserSnapshotDatabase()
  if (!database) return null
  try {
    const row = await browserSnapshotRequest<{ key: string; value: string } | undefined>(database.transaction(BROWSER_APP_DATA_STORE, 'readonly').objectStore(BROWSER_APP_DATA_STORE).get(key))
    return row?.value ?? null
  } catch { return null }
}

async function writeBrowserAppData(key: string, value: string): Promise<boolean> {
  const database = await openBrowserSnapshotDatabase()
  if (!database) return false
  try {
    await browserSnapshotRequest(database.transaction(BROWSER_APP_DATA_STORE, 'readwrite').objectStore(BROWSER_APP_DATA_STORE).put({ key, value }))
    return true
  } catch { return false }
}

async function deleteBrowserAppData(key: string): Promise<boolean> {
  const database = await openBrowserSnapshotDatabase()
  if (!database) return false
  try {
    await browserSnapshotRequest(database.transaction(BROWSER_APP_DATA_STORE, 'readwrite').objectStore(BROWSER_APP_DATA_STORE).delete(key))
    return true
  } catch { return false }
}

// Large, user-created state belongs in SQLite/IndexedDB. A legacy localStorage
// value is removed only after the durable copy has been written successfully.
export async function loadDurableData<T>(key: string, validate: (value: unknown) => T | null): Promise<T | null> {
  const database = await getDatabase().catch(() => null)
  const stored = database
    ? (await database.select<Array<{ value: string }>>('SELECT value FROM app_data WHERE key = ?', [key]))[0]?.value ?? null
    : await readBrowserAppData(key)
  if (stored !== null) {
    try { return validate(JSON.parse(stored)) } catch { return null }
  }
  const legacy = typeof localStorage === 'undefined' ? null : localStorage.getItem(key)
  if (legacy === null) return null
  let value: T | null = null
  try { value = validate(JSON.parse(legacy)) } catch { return null }
  if (value === null) return null
  const serialized = JSON.stringify(value)
  const saved = database
    ? Boolean(await database.execute('INSERT OR REPLACE INTO app_data (key, value, updated_at) VALUES (?, ?, ?)', [key, serialized, Date.now()]))
    : await writeBrowserAppData(key, serialized)
  if (saved) localStorage.removeItem(key)
  return value
}

export async function saveDurableData(key: string, value: unknown): Promise<void> {
  const serialized = JSON.stringify(value)
  const database = await getDatabase().catch(() => null)
  if (database) await database.execute('INSERT OR REPLACE INTO app_data (key, value, updated_at) VALUES (?, ?, ?)', [key, serialized, Date.now()])
  else if (!(await writeBrowserAppData(key, serialized))) {
    localStorage.setItem(key, serialized)
    return
  }
  try { localStorage.removeItem(key) } catch { /* Durable copy is authoritative. */ }
}

export async function deleteDurableData(key: string): Promise<void> {
  const database = await getDatabase().catch(() => null)
  if (database) await database.execute('DELETE FROM app_data WHERE key = ?', [key])
  else await deleteBrowserAppData(key)
  try { localStorage.removeItem(key) } catch { /* Durable copy is already deleted. */ }
}

function snapshotIndex() {
  const saved = readJson<string[]>(SNAPSHOT_INDEX_KEY, [])
  if (saved.length) return saved
  const legacy = readJson<ReaderDocument[]>(LEGACY_SNAPSHOT_KEY, [])
  if (!legacy.length) return []
  for (const document of legacy) writeJson(snapshotKey(document.id), document)
  const ids = legacy.map((document) => document.id)
  writeJson(SNAPSHOT_INDEX_KEY, ids)
  localStorage.removeItem(LEGACY_SNAPSHOT_KEY)
  return ids
}

function validKnowledgeCitation(value: unknown): value is KnowledgeConversation['messages'][number]['citations'][number] {
  if (!value || typeof value !== 'object') return false
  const citation = value as Partial<KnowledgeConversation['messages'][number]['citations'][number]>
  return Number.isFinite(citation.index) && typeof citation.documentId === 'string' && typeof citation.documentTitle === 'string'
    && typeof citation.documentPath === 'string' && typeof citation.regionId === 'string'
    && typeof citation.excerpt === 'string' && typeof citation.sourceHash === 'string'
}

function validKnowledgeMessage(value: unknown): value is KnowledgeConversation['messages'][number] {
  if (!value || typeof value !== 'object') return false
  const message = value as Partial<KnowledgeConversation['messages'][number]>
  return typeof message.id === 'string' && (message.role === 'user' || message.role === 'assistant')
    && typeof message.content === 'string' && Number.isFinite(message.createdAt)
    && Array.isArray(message.citations) && message.citations.every(validKnowledgeCitation)
    && (message.toolsUsed === undefined || (Array.isArray(message.toolsUsed) && message.toolsUsed.every(tool => typeof tool === 'string')))
}

function validKnowledgeConversations(value: unknown): KnowledgeConversation[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const conversation = item as Partial<KnowledgeConversation>
    if (typeof conversation.id !== 'string' || typeof conversation.title !== 'string'
      || !Number.isFinite(conversation.createdAt) || !Number.isFinite(conversation.updatedAt)
      || !Array.isArray(conversation.sourceIds) || !Array.isArray(conversation.messages)) return []
    return [{
      id: conversation.id, title: conversation.title,
      sourceIds: conversation.sourceIds.filter((id): id is string => typeof id === 'string'),
      createdAt: conversation.createdAt!, updatedAt: conversation.updatedAt!,
      messages: conversation.messages.filter(validKnowledgeMessage),
    }]
  })
}

function validKnowledgeActivity(value: unknown): KnowledgeActivity {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(Object.entries(value).flatMap(([day, count]) =>
    /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(count) && Number(count) >= 0
      ? [[day, Math.floor(Number(count))]] : []))
}

function readKnowledgeConversations() {
  return validKnowledgeConversations(readJson<unknown>(KNOWLEDGE_CONVERSATIONS_KEY, []))
}

async function writeKnowledgeConversationToDatabase(database: NonNullable<DatabaseConnection>, conversation: KnowledgeConversation) {
  await database.execute('INSERT OR REPLACE INTO knowledge_conversations (id, title, source_ids, messages, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [conversation.id, conversation.title, JSON.stringify(conversation.sourceIds), JSON.stringify(conversation.messages), conversation.createdAt, conversation.updatedAt])
}

export async function loadKnowledgeConversations(): Promise<KnowledgeConversation[]> {
  const local = readKnowledgeConversations()
  const database = await getDatabase()
  const saved = database
    ? (await database.select<Array<{ id: string; title: string; sourceIds: string; messages: string; createdAt: number; updatedAt: number }>>('SELECT id, title, source_ids as sourceIds, messages, created_at as createdAt, updated_at as updatedAt FROM knowledge_conversations')).flatMap((row) => {
      try {
        const conversation = { ...row, sourceIds: JSON.parse(row.sourceIds), messages: JSON.parse(row.messages) }
        return validKnowledgeConversations([conversation])
      } catch { return [] }
    })
    : await readBrowserKnowledgeConversations()
  const merged = new Map(local.map((conversation) => [conversation.id, conversation]))
  for (const conversation of saved) {
    const previous = merged.get(conversation.id)
    if (!previous || previous.updatedAt < conversation.updatedAt) merged.set(conversation.id, conversation)
  }
  const conversations = [...merged.values()].sort((a, b) => b.updatedAt - a.updatedAt)
  try { writeJson(KNOWLEDGE_CONVERSATIONS_KEY, conversations) } catch { /* The durable store remains authoritative. */ }
  const savedById = new Map(saved.map((conversation) => [conversation.id, conversation.updatedAt]))
  const unsynced = conversations.filter((conversation) => (savedById.get(conversation.id) ?? -1) < conversation.updatedAt)
  if (unsynced.length) {
    if (database) await Promise.all(unsynced.map((conversation) => writeKnowledgeConversationToDatabase(database, conversation)))
    else await Promise.all(unsynced.map(writeBrowserKnowledgeConversation))
  }
  return conversations
}

export async function saveKnowledgeConversation(conversation: KnowledgeConversation): Promise<void> {
  const conversations = readKnowledgeConversations()
  const database = await getDatabase()
  if (database) await writeKnowledgeConversationToDatabase(database, conversation)
  else if (!(await writeBrowserKnowledgeConversation(conversation))) {
    writeJson(KNOWLEDGE_CONVERSATIONS_KEY, [conversation, ...conversations.filter((item) => item.id !== conversation.id)])
    return
  }
  try { writeJson(KNOWLEDGE_CONVERSATIONS_KEY, [conversation, ...conversations.filter((item) => item.id !== conversation.id)]) } catch { /* The durable store already has it. */ }
}

export async function deleteKnowledgeConversation(conversationId: string): Promise<void> {
  const database = await getDatabase()
  if (database) await database.execute('DELETE FROM knowledge_conversations WHERE id = ?', [conversationId])
  else if (!(await deleteBrowserKnowledgeConversation(conversationId))) {
    writeJson(KNOWLEDGE_CONVERSATIONS_KEY, readKnowledgeConversations().filter((item) => item.id !== conversationId))
    return
  }
  try { writeJson(KNOWLEDGE_CONVERSATIONS_KEY, readKnowledgeConversations().filter((item) => item.id !== conversationId)) } catch { /* The durable store already deleted it. */ }
}

export async function loadKnowledgeActivity(): Promise<KnowledgeActivity> {
  const local = validKnowledgeActivity(readJson<unknown>(KNOWLEDGE_ACTIVITY_KEY, {}))
  const database = await getDatabase()
  if (!database) return local
  const rows = await database.select<Array<{ day: string; answerCount: number }>>('SELECT day, answer_count as answerCount FROM knowledge_activity')
  if (!rows.length) {
    await Promise.all(Object.entries(local).map(([day, count]) => database.execute('INSERT OR REPLACE INTO knowledge_activity (day, answer_count) VALUES (?, ?)', [day, count])))
    return local
  }
  const activity = { ...local }
  for (const row of rows) {
    const count = Number(row.answerCount)
    if (/^\d{4}-\d{2}-\d{2}$/.test(row.day) && Number.isFinite(count) && count >= 0) activity[row.day] = Math.max(activity[row.day] ?? 0, count)
  }
  writeJson(KNOWLEDGE_ACTIVITY_KEY, activity)
  return activity
}

export async function recordKnowledgeAnswer(day: string): Promise<KnowledgeActivity> {
  const activity = validKnowledgeActivity(readJson<unknown>(KNOWLEDGE_ACTIVITY_KEY, {}))
  activity[day] = (activity[day] ?? 0) + 1
  writeJson(KNOWLEDGE_ACTIVITY_KEY, activity)
  const database = await getDatabase()
  await database?.execute('INSERT INTO knowledge_activity (day, answer_count) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET answer_count = answer_count + 1', [day])
  return activity
}

export async function saveDocument(document: DocumentRecord): Promise<void> {
  // The reader snapshot is the source of truth; avoid storing the Markdown twice.
  const browserStore = await openBrowserSnapshotDatabase()
  if (!browserStore) {
    const { source: _source, ...metadata } = document
    writeJson(`moyue:document:${document.id}`, metadata)
  }
  const db = await getDatabase()
  await db?.execute('INSERT OR REPLACE INTO documents (id, path, title, source_hash, source, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [document.id, document.path, document.title, document.sourceHash, document.source ?? null, document.updatedAt])
}

export async function saveDocumentSnapshot(document: ReaderDocument): Promise<void> {
  // Dragged browser files have no reusable path after refresh. Keep their source,
  // but rebuild derived HTML/regions on startup.
  const snapshot: ReaderDocument = { ...document, headings: [], regions: [], wordCount: 0, estimatedReadMinutes: 0 }
  if (await writeBrowserSnapshot(snapshot)) return
  const ids = snapshotIndex()
  writeJson(snapshotKey(document.id), snapshot)
  if (!ids.includes(document.id)) writeJson(SNAPSHOT_INDEX_KEY, [...ids, document.id])
}

export async function loadKnowledgeVectors(documentId: string, sourceHash: string, digest: string, version: string): Promise<string | undefined> {
  const db = await getDatabase()
  if (!db) return
  const [row] = await db.select<Array<{ vectors: string }>>(
    'SELECT vectors FROM knowledge_embeddings WHERE document_id = ? AND source_hash = ? AND model_digest = ? AND index_version = ?',
    [documentId, sourceHash, digest, version],
  )
  return row?.vectors
}

export async function saveKnowledgeVectors(documentId: string, sourceHash: string, digest: string, version: string, vectors: string) {
  const db = await getDatabase()
  await db?.execute('INSERT OR REPLACE INTO knowledge_embeddings (document_id, source_hash, model_digest, index_version, vectors) VALUES (?, ?, ?, ?, ?)',
    [documentId, sourceHash, digest, version, vectors])
}

export async function deleteKnowledgeVectors(documentId: string) {
  const db = await getDatabase()
  await db?.execute('DELETE FROM knowledge_embeddings WHERE document_id = ?', [documentId])
}

export async function inspectDatabaseStorage() {
  const db = await getDatabase()
  if (!db) return null
  const [usage] = await db.select<{ indexCount: number; indexBytes: number; databaseBytes: number; freeBytes: number }[]>(
    `SELECT
      (SELECT count(*) FROM knowledge_embeddings) AS indexCount,
      (SELECT coalesce(sum(length(vectors)), 0) FROM knowledge_embeddings) AS indexBytes,
      (SELECT page_count FROM pragma_page_count) * (SELECT page_size FROM pragma_page_size) AS databaseBytes,
      (SELECT freelist_count FROM pragma_freelist_count) * (SELECT page_size FROM pragma_page_size) AS freeBytes`,
  )
  return usage
}

export async function clearKnowledgeVectorCache() {
  const db = await getDatabase()
  await db?.execute('DELETE FROM knowledge_embeddings')
}

export async function compactDatabase() {
  const db = await getDatabase()
  if (db) {
    await db.execute('VACUUM')
    await db.select('PRAGMA wal_checkpoint(TRUNCATE)')
  }
}

export async function deleteDocument(documentId: string): Promise<void> {
  await deleteBrowserSnapshot(documentId)
  const ids = snapshotIndex()
  writeJson(SNAPSHOT_INDEX_KEY, ids.filter((id) => id !== documentId))
  localStorage.removeItem(snapshotKey(documentId))
  localStorage.removeItem(`moyue:document:${documentId}`)
  localStorage.removeItem(`moyue:progress:${documentId}`)
  localStorage.removeItem(`moyue:annotations:${documentId}`)
  const db = await getDatabase()
  await db?.execute('DELETE FROM documents WHERE id = ?', [documentId])
  await db?.execute('DELETE FROM progress WHERE document_id = ?', [documentId])
  await db?.execute('DELETE FROM annotations WHERE document_id = ?', [documentId])
  await deleteKnowledgeVectors(documentId)
}

export function loadDocumentSnapshots(): ReaderDocument[] {
  return snapshotIndex()
    .map((id) => readJson<ReaderDocument | null>(snapshotKey(id), null))
    .filter((document): document is ReaderDocument => Boolean(document))
}

export async function loadDocumentSnapshotsAsync(): Promise<ReaderDocument[]> {
  const local = loadDocumentSnapshots()
  const browser = await readBrowserSnapshots()
  const merged = new Map(local.map((document) => [document.id, document]))
  browser.forEach((document) => merged.set(document.id, document))
  return [...merged.values()]
}

export async function saveProgress(progress: ReadingProgress): Promise<void> {
  writeJson(`moyue:progress:${progress.documentId}`, progress)
  const db = await getDatabase()
  await db?.execute('INSERT OR REPLACE INTO progress (document_id, region_id, heading_id, scroll_percent, reading_time, updated_at) VALUES (?, ?, ?, ?, ?, ?)', [progress.documentId, progress.regionId, progress.headingId, progress.scrollPercent, progress.readingTime, progress.updatedAt])
}

export async function getProgress(documentId: string): Promise<ReadingProgress | null> {
  const local = getLocalProgress(documentId)
  if (local) return local
  const db = await getDatabase()
  if (!db) return null
  const rows = await db.select<ReadingProgress[]>('SELECT document_id as documentId, region_id as regionId, heading_id as headingId, scroll_percent as scrollPercent, reading_time as readingTime, updated_at as updatedAt FROM progress WHERE document_id = ?', [documentId])
  return rows[0] ?? null
}

export function getLocalProgress(documentId: string): ReadingProgress | null {
  return readJson<ReadingProgress | null>(`moyue:progress:${documentId}`, null)
}

export async function saveAnnotation(annotation: Annotation): Promise<void> {
  const key = `moyue:annotations:${annotation.documentId}`
  const existing = readJson<Annotation[]>(key, [])
  writeJson(key, [...existing.filter((item) => item.id !== annotation.id), annotation])
  const db = await getDatabase()
  await db?.execute('INSERT OR REPLACE INTO annotations (id, document_id, region_id, selected_text, color, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [annotation.id, annotation.documentId, annotation.regionId, annotation.selectedText, annotation.color, annotation.note, annotation.createdAt])
}

export async function deleteAnnotation(annotation: Annotation): Promise<void> {
  const key = `moyue:annotations:${annotation.documentId}`
  const existing = readJson<Annotation[]>(key, [])
  writeJson(key, existing.filter((item) => item.id !== annotation.id))
  const db = await getDatabase()
  await db?.execute('DELETE FROM annotations WHERE id = ?', [annotation.id])
}

export function loadAnnotations(documentId: string): Annotation[] {
  return readJson<Annotation[]>(`moyue:annotations:${documentId}`, [])
}
