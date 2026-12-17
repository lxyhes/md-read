import { diffLines } from 'diff'

export interface ConflictPart {
  disk: string
  draft: string
  changed: boolean
}

export function conflictParts(disk: string, draft: string): ConflictPart[] {
  disk = disk.replaceAll('\r\n', '\n')
  draft = draft.replaceAll('\r\n', '\n')
  const changes = diffLines(disk, draft, { timeout: 120, maxEditLength: 2000 })
  if (!changes || changes.length > 1500) return [{ disk, draft, changed: disk !== draft }]
  const parts: ConflictPart[] = []
  for (const change of changes) {
    if (!change.added && !change.removed) {
      parts.push({ disk: change.value, draft: change.value, changed: false })
      continue
    }
    if (!parts.at(-1)?.changed) parts.push({ disk: '', draft: '', changed: true })
    parts.at(-1)![change.added ? 'draft' : 'disk'] += change.value
  }
  return parts
}
