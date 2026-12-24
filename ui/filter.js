import { inRange } from './matching.js'

export const baseFilters = {
  term: '',
  pack: '',
  subs: '',
  unknown: true,
  full: false,
  verified: false,
  resolutions: [],
  audio: '',
  source: '',
  indexer: '',
  codec: '',
  edition: '',
  releaseOpen: false,
  confidence: '',
  releaseTitle: '',
  year: '',
  season: '',
  episode: '',
  releasedFrom: '',
  releasedThrough: '',
  minMbps: '',
  maxMbps: '',
  includeMissing: false,
  hdr: '',
  channels: '',
  format: '',
  max: '',
  ready: false,
  library: false,
  cache: '',
}

function matchesRelease(row, f) {
  const { release } = row
  if (!release) return true
  if (f.confidence && f.confidence !== release.confidence) return false
  if (f.releaseTitle && (release.title ? release.title !== f.releaseTitle : !f.includeMissing)) return false
  for (const [key, last] of [['year'], ['season', release.lastSeason], ['episode', release.lastEpisode]]) {
    if (f[key] && (release[key] == null ? !f.includeMissing : !inRange(f[key], release[key], last)))
      return false
  }
  if (f.releasedFrom || f.releasedThrough) {
    if (!release.date && !f.includeMissing) return false
    if (
      release.date &&
      ((f.releasedFrom && release.date < f.releasedFrom) ||
        (f.releasedThrough && release.date > f.releasedThrough))
    )
      return false
  }
  if (f.minMbps || f.maxMbps) {
    const rate = row.bitrate || row.estimatedBitrate
    if (!rate) return f.includeMissing
    if ((f.minMbps && rate < Number(f.minMbps) * 1e6) || (f.maxMbps && rate > Number(f.maxMbps) * 1e6))
      return false
  }
  return true
}

export function unknown(row) {
  return row.evidence === 'unknown' || row.subs.some((t) => !t.lang)
}

export function matches(row, f) {
  if (f.pack && !matchesPack(row, f.pack)) return false
  if (!matchesRelease(row, f)) return false
  if (f.verified && row.evidence !== 'inspected') return false
  if (!f.unknown && !f.subs && !f.full && row.evidence === 'unknown') return false
  if (f.subs || f.full) {
    const match = row.subs.some((t) => (!f.subs || t.lang === f.subs) && (!f.full || t.forced === false))
    if (
      !match &&
      !(
        f.unknown &&
        !f.verified &&
        (unknown(row) || (f.full && row.subs.some((t) => (!f.subs || t.lang === f.subs) && t.forced == null)))
      )
    )
      return false
  }
  if (f.audio && !row.audio.some((t) => t.lang === f.audio)) return false
  if (f.resolutions.length && !f.resolutions.includes(row.resolution)) return false
  if (f.max && (!row.bytes || row.bytes > Number(f.max) * 1024 ** 3)) return false
  if (f.ready && !row.playable) return false
  if (f.library && !row.match) return false
  if (
    f.cache &&
    f.cache !== (row.cachedRD === true ? 'Cached' : row.cachedRD === false ? 'Uncached' : 'Unknown')
  )
    return false
  if (
    ['source', 'indexer', 'codec', 'edition', 'format', 'hdr', 'channels'].some(
      (k) => f[k] && f[k] !== row[k],
    )
  )
    return false
  const text = [row.file, row.folderName, row.pack?.name, row.detail, row.indexer, row.source]
    .join(' ')
    .toLowerCase()
  return f.term
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}

export function matchesPack(row, kind) {
  if (kind === 'multi') return !!row.pack
  if (kind === 'videos') return row.pack?.videos > 1
  return row.pack?.kind === kind
}

export const defaultSort = { key: 'quality', asc: false }
const formats = ['DVD', 'HDTV', 'WEBRip', 'WEB-DL', 'BluRay', 'Remux']

export function sorted(rows, { key, asc } = defaultSort) {
  if (!key) return rows
  return [...rows].sort((a, b) => {
    if (key === 'quality')
      return (
        (b.resolution || 0) - (a.resolution || 0) ||
        formats.indexOf(b.format) - formats.indexOf(a.format) ||
        (b.bitrate || b.estimatedBitrate || 0) - (a.bitrate || a.estimatedBitrate || 0)
      )
    const l = key === 'bitrate' ? a.bitrate || a.estimatedBitrate : a[key],
      r = key === 'bitrate' ? b.bitrate || b.estimatedBitrate : b[key]
    const missing = (v) => v == null || v === '' || (v === 0 && key !== 'seeders')
    if (missing(l) || missing(r)) return Number(missing(l)) - Number(missing(r))
    const result =
      typeof l === 'number' ? l - r : String(l).localeCompare(String(r), undefined, { numeric: true })
    return asc ? result : -result
  })
}
