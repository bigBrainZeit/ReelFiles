import { fileKey } from '../src/fileInfo.js'
import { withPacks } from './packs.js'

const facts = [
  'dimensions',
  'resolution',
  'bitDepth',
  'fps',
  'bitrate',
  'duration',
  'container',
  'codec',
  'hdr',
  'channels',
]

function shareFileInfo(row, group) {
  if (!group || group.conflict) return row
  if (row.evidence === 'inspected' && (!row.savedInspection || group.inspected?.savedInspection)) return row
  const result = { ...row }
  const measured = group.inspected
  if (group.bytes) result.bytes = group.bytes
  if (measured) {
    for (const key of facts) if (measured[key]) result[key] = measured[key]
    result.audio = measured.audio
    result.subs = measured.subs
    result.evidence = 'inspected'
    result.savedInspection = measured.savedInspection
    result.infoSource = 'Local MediaInfo · ' + measured.source
    return result
  }
  if (!row.audio.length && group.audio) result.audio = group.audio
  if (row.evidence === 'unknown' && group.subs && !group.conflictingSubs) {
    result.subs = group.subs
    result.evidence = 'reported'
    result.infoSource = 'Track report · ' + group.subSource
  }
  for (const key of facts) if (!result[key] && group[key]) result[key] = group[key]
  return result
}

export function enrichResults(rows, title) {
  const files = new Map()
  const cache = new Map()
  for (const row of rows) {
    if (row.hash && row.rdCached != null) {
      const previous = cache.get(row.hash)
      if (!previous) cache.set(row.hash, row)
      else if (previous.rdCached !== row.rdCached) cache.set(row.hash, { conflict: true })
    }
    const key = fileKey(row)
    if (!key) continue
    const group = files.get(key) || {}
    files.set(key, group)
    if (row.exactBytes && group.bytes && row.exactBytes !== group.bytes) group.conflict = true
    if (row.exactBytes) group.bytes = row.exactBytes
    if (row.evidence === 'inspected' && (!group.inspected || !row.savedInspection)) group.inspected = row
    if (row.evidence === 'reported') {
      if (group.subs && JSON.stringify(group.subs) !== JSON.stringify(row.subs)) group.conflictingSubs = true
      group.subs ??= row.subs
      group.subSource ??= row.infoSource || row.source
    }
    if (row.audio.length) group.audio ??= row.audio
    for (const field of facts) if (row[field]) group[field] ??= row[field]
  }
  const enriched = rows.map((row) => {
    const result = shareFileInfo(row, files.get(fileKey(row)))
    const report = cache.get(row.hash)
    return report && !report.conflict && row.rdCached == null
      ? { ...result, rdCached: report.rdCached, rdVia: report.source }
      : result
  })
  return withPacks(enriched, title)
}
