import type { KnowledgeSearchMatch } from './knowledgeSearch'
import type { ReaderDocument } from './types'
import type { AiMessage } from './aiProvider'

export type KnowledgeCitation = {
  index: number
  documentId: string
  documentTitle: string
  documentPath: string
  regionId: string
  excerpt: string
  sourceHash: string
}

export type KnowledgeMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: number
  citations: KnowledgeCitation[]
  keywordFallback?: boolean
  toolsUsed?: string[]
}

export type KnowledgeConversation = {
  id: string
  title: string
  sourceIds: string[]
  createdAt: number
  updatedAt: number
  messages: KnowledgeMessage[]
}

export type KnowledgeActivity = Record<string, number>
export type CitationState = 'current' | 'updated' | 'removed' | 'position-missing'

export function createKnowledgeId() {
  return globalThis.crypto?.randomUUID?.() ?? `knowledge-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function createKnowledgeMessage(role: KnowledgeMessage['role'], content: string, citations: KnowledgeCitation[] = [], createdAt = Date.now()): KnowledgeMessage {
  return { id: createKnowledgeId(), role, content, citations, createdAt }
}

const AI_FAILURE_PREFIX = 'AI 服务暂时不可用：'

export function messagesForKnowledgeQuestion(messages: KnowledgeMessage[], question: string) {
  const latest = messages.at(-1)
  const previous = messages.at(-2)
  if (latest?.role === 'assistant' && latest.content.startsWith(AI_FAILURE_PREFIX)
    && previous?.role === 'user' && previous.content === question) return messages.slice(0, -1)
  if (latest?.role === 'user' && latest.content === question) return messages
  return [...messages, createKnowledgeMessage('user', question)]
}

export function isKnowledgeCapabilityQuestion(question: string) {
  const normalized = question.trim().replace(/^(?:请问[，,]?\s*)/, '').replace(/[？?。！!]+$/, '').trim()
  return /^(?:你|墨阅|知识库助手)(?:都|还)?(?:可以|能)(?:(?:做|干)(?:什么|些什么)|(?:帮(?:助)?我)?(?:解决|回答)(?:什么|哪些)(?:问题|类型的问题)|(?:帮|帮助)我(?:做)?(?:什么|些什么))$/.test(normalized)
    || /^(?:你|墨阅|知识库助手)(?:都|还)?有(?:什么|哪些)功能$/.test(normalized)
}

export function knowledgeArticleReview(question: string, sources: ReaderDocument[]) {
  const title = question.match(/《([^》]+)》/)?.[1].trim()
  if (!title && !/(?:这|那)(?:一)?(?:篇|份(?:文档|资料)|个(?:文档|资料))/.test(question)) return null
  if (!/(?:评价|点评|怎么看|怎么样|好不好|写得如何)/.test(question)) return null
  const matching = title ? sources.filter(source => source.title.replace(/\.(?:md|markdown|qmd)$/i, '') === title) : sources
  return { source: matching.length === 1 ? matching[0] : undefined }
}

export function knowledgeDocumentOverview(question: string, sources: ReaderDocument[]) {
  const match = /^(?:请\s*)?(?:[「《]([^」》]+)[」》]\s*(?:讲了什么|主要讲什么|的(?:核心观点|主要内容)是什么)|(?:总结|概括|介绍)\s*[「《]([^」》]+)[」》](?:的(?:核心观点|主要内容))?)[？?。!！]*$/u.exec(question.trim())
  if (!match) return []
  const name = (match[1] ?? match[2]).trim().replace(/\\/g, '/').toLowerCase()
  return sources.filter(source => {
    const path = source.path.replace(/\\/g, '/')
    return [source.title, path, path.split('/').at(-1) ?? ''].some(value => {
      const normalized = value.toLowerCase()
      return normalized === name || normalized.replace(/\.(?:md|markdown|qmd)$/i, '') === name
    })
  })
}

export function validatedKnowledgeAnswer(content: string, citations: KnowledgeCitation[]) {
  const invalidFormat = { content: 'AI 返回的内容不符合总结格式。', citations: [] }
  const structured = content.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/i)?.[1] ?? content.trim()
  let payload: { claims?: unknown; insufficient?: unknown } | null
  try {
    payload = JSON.parse(structured) as typeof payload
  } catch { return invalidFormat }
  if (!Array.isArray(payload?.claims) || typeof payload.insufficient !== 'boolean') return invalidFormat
  if (!payload.claims.length && payload.insufficient) return { content: '现有资料不足以回答这个问题。', citations: [] }

  const normalize = (text: string) => text.replace(/\s+/g, ' ').trim()
  const excerpts = new Map(citations.map(citation => {
    const excerpt = normalize(citation.excerpt)
    const sentences = excerpt.split(/(?<=[。！？!?])\s*|(?<=\.)\s+/u)
    return [citation.index, new Set([excerpt, ...sentences.map(normalize)])] as const
  }))
  const used = new Set<number>()
  const claims = payload.claims.flatMap((value: unknown) => {
    if (!value || typeof value !== 'object') return []
    const claim = value as { text?: unknown; sources?: unknown; citations?: unknown }
    if (typeof claim.text !== 'string') return []
    const text = normalize(claim.text)
    if (!text) return []
    const references = Array.isArray(claim.sources)
      ? claim.sources.filter((index: unknown): index is number => typeof index === 'number' && excerpts.has(index))
      : Array.isArray(claim.citations) ? claim.citations.flatMap((citation: unknown) => {
        if (typeof citation === 'number') return excerpts.get(citation)?.has(text) ? [citation] : []
        if (!citation || typeof citation !== 'object') return []
        const { index, quote } = citation as { index?: unknown; quote?: unknown }
        if (typeof index !== 'number' || typeof quote !== 'string') return []
        const evidence = normalize(quote)
        return evidence && excerpts.get(index)?.has(evidence) ? [index] : []
      }) : []
    const indexes = [...new Set(references)]
    if (!indexes.length) return []
    indexes.forEach(index => used.add(index))
    return [`• ${text} ${indexes.map(index => `[${index}]`).join('')}`]
  })
  if (!claims.length) return { content: 'AI 返回的要点没有可核对的原文引用。', citations: [] }
  if (payload.insufficient || claims.length < payload.claims.length) claims.push('现有资料无法确认其余部分。')
  return { content: claims.join('\n'), citations: citations.filter(citation => used.has(citation.index)) }
}

export function knowledgeAnswerLines(message: KnowledgeMessage) {
  return message.content.split('\n').map(line => {
    const suffix = / (\[\d+\](?:\[\d+\])*)$/.exec(line)
    if (!line.startsWith('• ') || !suffix) return { text: line, citations: [] }
    const citations = Array.from(suffix[1].matchAll(/\[(\d+)\]/g), match =>
      message.citations.find(citation => citation.index === Number(match[1])))
    if (!citations.every(citation => citation !== undefined)) return { text: line, citations: [] }
    return { text: line.slice(0, suffix.index), citations }
  })
}

export function titleForKnowledgeQuestion(question: string) {
  const title = question.replace(/\s+/g, ' ').trim()
  return title.length > 42 ? `${title.slice(0, 41)}…` : title || '新对话'
}

export function availableKnowledgeSourceIds(sourceIds: string[], availableIds: string[]) {
  const available = new Set(availableIds)
  return [...new Set(sourceIds.filter((id) => available.has(id)))]
}

export function knowledgeRetrievalQuery(question: string, messages: KnowledgeMessage[]) {
  const followUp = /^(?:请)?(?:继续|再解释|展开|详细说明|举例|举个例子|总结一下|它|这个|这些|这段|上面|上述|前面|为什么[？?]?$|怎么做[？?]?$|如何做[？?]?$)|\b(?:it|that|those|these|continue|elaborate)\b/i
  if (!followUp.test(question.trim())) return question
  const previous = messages.filter((message) => message.role === 'user' && message.content !== question).slice(-4)
  const context: string[] = []
  for (const message of previous.reverse()) {
    context.unshift(message.content.slice(0, 500))
    if (!followUp.test(message.content.trim())) break
  }
  return [...context, question].join(' ')
}

export function filterKnowledgeConversations(conversations: KnowledgeConversation[], query: string) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  return conversations.filter((conversation) => {
    const content = `${conversation.title}\n${conversation.messages.map((message) => message.content).join('\n')}`.toLocaleLowerCase()
    return terms.every((term) => content.includes(term))
  }).slice().sort((a, b) => b.updatedAt - a.updatedAt)
}

export function citationsForMatches(matches: KnowledgeSearchMatch[]): KnowledgeCitation[] {
  return matches.map((match, index) => ({
    index: index + 1,
    documentId: match.document.id,
    documentTitle: match.document.title,
    documentPath: match.document.path,
    regionId: match.region.id,
    excerpt: match.snippet,
    sourceHash: match.document.sourceHash,
  }))
}

export function recentKnowledgeContext(messages: KnowledgeMessage[], limit = 4, characterLimit = 8000): AiMessage[] {
  const recent = messages.filter((message) => (message.role === 'user' || message.role === 'assistant')
    && !(message.role === 'assistant' && message.content.startsWith('AI 服务暂时不可用：'))).slice(-limit)
  let remaining = characterLimit
  const bounded: AiMessage[] = []
  for (let index = recent.length - 1; index >= 0 && remaining > 0; index -= 1) {
    const message = recent[index]
    const content = message.content.length > remaining
      ? `${remaining > 1 ? '…' : ''}${message.content.slice(-(remaining > 1 ? remaining - 1 : 1))}`
      : message.content
    bounded.unshift({ role: message.role, content })
    remaining -= content.length
  }
  return bounded
}

function normalizedCitationText(value: string) {
  return value.replace(/…/g, '').replace(/\s+/g, ' ').trim()
}

export function citationRegionId(citation: KnowledgeCitation, documents: ReaderDocument[]) {
  const document = documents.find((item) => item.id === citation.documentId)
  if (!document) return null
  if (citation.sourceHash === document.sourceHash && document.regions.some(region => region.id === citation.regionId)) return citation.regionId
  const excerpt = normalizedCitationText(citation.excerpt)
  if (!excerpt) return null
  const matches = document.regions.filter((region) => {
    const rows = region.metadata?.tableRows
    return normalizedCitationText(region.textContent).includes(excerpt)
      || (Array.isArray(rows) && normalizedCitationText(rows.join(' ')).includes(excerpt))
  })
  return matches.find(region => region.id === citation.regionId)?.id
    ?? (matches.length === 1 ? matches[0].id : null)
}

export function citationChapter(citation: KnowledgeCitation, document?: ReaderDocument) {
  if (!document) return ''
  const id = citationRegionId(citation, [document])
  const target = document.regions.find(region => region.id === id)
  if (!target) return ''
  const headings = new Set(document.headings.map(heading => heading.regionId))
  for (let i = target.index; i >= 0; i--) {
    const region = document.regions[i]
    if (headings.has(region.id)) return region.textContent
  }
  return ''
}

export function migrateKnowledgeDocument(conversation: KnowledgeConversation, previous: ReaderDocument, next: ReaderDocument) {
  if (previous.id === next.id) return conversation
  const sourceIds = [...new Set(conversation.sourceIds.map((id) => id === previous.id ? next.id : id))]
  const messages = conversation.messages.map((message) => ({
    ...message,
    citations: message.citations.map(citation => migrateKnowledgeCitation(citation, previous, next)),
  }))
  const changed = sourceIds.some((id, index) => id !== conversation.sourceIds[index])
    || messages.some((message, index) => message.citations.some((citation, citationIndex) => citation !== conversation.messages[index]?.citations[citationIndex]))
  return changed ? { ...conversation, sourceIds, messages, updatedAt: Date.now() } : conversation
}

export function migrateKnowledgeCitation(citation: KnowledgeCitation, previous: ReaderDocument, next: ReaderDocument): KnowledgeCitation {
  if (citation.documentId !== previous.id || previous.id === next.id) return citation
  const migrated = { ...citation, documentId: next.id, documentTitle: next.title, documentPath: next.path }
  if (previous.sourceHash !== next.sourceHash) {
    return { ...migrated, regionId: citationRegionId(migrated, [next]) ?? citation.regionId }
  }
  const index = previous.regions.findIndex(region => region.id === citation.regionId)
  return { ...migrated, regionId: next.regions[index]?.id ?? citation.regionId }
}

export function localDayKey(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function summarizeKnowledgeActivity(activity: KnowledgeActivity, now = new Date()) {
  let activeDays = 0
  let answers = 0
  for (let offset = 0; offset < 7; offset += 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset, 12)
    const count = Math.max(0, activity[localDayKey(day)] ?? 0)
    if (count > 0) activeDays += 1
    answers += count
  }
  return { activeDays, answers }
}

export function citationState(citation: KnowledgeCitation, documents: ReaderDocument[]): CitationState {
  const document = documents.find((item) => item.id === citation.documentId)
  if (!document) return 'removed'
  if (!citationRegionId(citation, documents)) return 'position-missing'
  return document.sourceHash === citation.sourceHash ? 'current' : 'updated'
}

export function knowledgeCitationContext(citation: KnowledgeCitation, document: ReaderDocument | undefined) {
  const empty = { before: '', after: '' }
  if (!document || document.sourceHash !== citation.sourceHash) return empty
  const regionId = citationRegionId(citation, [document])
  const index = document.regions.findIndex(region => region.id === regionId)
  if (index < 0) return empty
  const text = document.regions[index].textContent.replace(/\s+/g, ' ').trim()
  const excerpt = citation.excerpt.trim().replace(/^…|…$/g, '').replace(/\s+/g, ' ').trim()
  const offset = excerpt ? text.indexOf(excerpt) : -1
  const before = offset < 0 ? '' : text.slice(0, offset).trim()
  const after = offset < 0 ? '' : text.slice(offset + excerpt.length).trim()
  const previous = [document.regions[index - 1]?.textContent.trim(), before].filter(Boolean).join('\n\n')
  const next = [after, document.regions[index + 1]?.textContent.trim()].filter(Boolean).join('\n\n')
  return {
    before: previous.length > 480 ? `…${previous.slice(-480)}` : previous,
    after: next.length > 480 ? `${next.slice(0, 480)}…` : next,
  }
}
