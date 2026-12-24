const clean = (name) =>
  String(name || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/(\d)\s*[-–—]\s*(?=\d)/g, '$1 to ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

function packLabel(name, series, seasons, titles) {
  let text = clean(name)
  const title = titles.find((t) => text === t || text.startsWith(t + ' '))
  if (title) text = text.slice(title.length)
  if (series) {
    if (/\b(?:s|season) *\d+ *(?:e|episode) *\d+\b/.test(text)) return
    const season =
      /\b(?:s|seasons?) *(\d{1,3})\b(?: (?:to |s|season )(\d{1,3})\b)?/.exec(text) ||
      /\b(\d{1,3})(?: to (\d{1,3}))? (?:serie|seria|rada)\b/.exec(text)
    if (season) {
      const first = Number(season[1])
      const last = Number(season[2] || first)
      const all = seasons.length && seasons.every((n) => n >= first && n <= last)
      return all && (last > first || /\bcomplete\b/.test(text)) ? 'complete' : 'season'
    }
    if (
      /\b(?:all seasons|complete series|full series|series complete|complete)\b/.test(text) &&
      !/\b(?:s\d+e\d+|season|episode)\b/.test(text)
    )
      return 'complete'
    if (/\bseason pack\b/.test(text)) return 'season'
  } else if (
    /\b(?:trilogy|trilogie|trilogia|saga|duology|quadrilogy|anthology|collection|box set|boxset|(?:movie|film)s? pack)\b/.test(
      text,
    ) &&
    !/\bcriterion collection\b/.test(text)
  ) {
    return 'collection'
  }
  if (/\b(?:multi file|pack)\b/.test(text)) return 'multi'
}

// A torrent can appear under different filenames or sources. Only its contents and pack evidence are shared.
export function withPacks(rows, selected) {
  const series = selected?.type === 'series'
  const seasons = selected?.seasons?.filter((s) => s > 0) || []
  const titles = [selected?.name, selected?.originalName, ...(selected?.aliases || [])]
    .map(clean)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
  const groups = new Map()
  const priority = { multi: 1, season: 2, collection: 2, complete: 3 }
  for (const row of rows) {
    const key = row.hash || row
    const group = groups.get(key) || {}
    groups.set(key, group)
    if (row.hasFiles && (!group.listingId || row.contents?.count > group.count)) group.listingId = row.id
    if (row.contents?.count > (group.count || 0)) {
      group.count = row.contents.count
      group.videos = row.contents.videos
      if (group.count > 1) group.bytes = row.contents.bytes
    }
    group.bytes ||= row.folderBytes
    if (row.fileIdx > 0) group.indexed = true
    if (row.folderBytes > row.exactBytes && row.exactBytes > 0) group.larger = true
    const labels = [row.folderName, row.detail?.split('\n', 1)[0], ...(row.file || '').split(/[\\/]/)]
    for (const label of labels) {
      if (!label || /https?:|magnet:/i.test(label)) continue
      const kind = packLabel(label, series, seasons, titles)
      if (priority[kind] > (priority[group.kind] || 0)) {
        group.kind = kind
        group.name = label
      }
    }
  }
  return rows.map((row) => {
    const pack = groups.get(row.hash || row)
    if (!(pack.count > 1 || pack.indexed || pack.larger || (pack.kind && !pack.count))) return row
    return { ...row, pack }
  })
}

// A provider can omit the torrent root or return only a basename. Never use list order as a file ID.
export function resolveFolderFiles(wanted, candidates, listing) {
  const path = (f) => f.file.replaceAll('\\', '/').replace(/^\/+/, '')
  const byName = new Map()
  for (const candidate of candidates) {
    const name = path(candidate).split('/').at(-1)
    if (!byName.has(name)) byName.set(name, [])
    byName.get(name).push(candidate)
  }
  const matched = new Set()
  for (const file of wanted) {
    const requested = path(file)
    const name = requested.split('/').at(-1)
    const possible = (byName.get(name) || []).filter((item) => {
      const actual = path(item)
      return (
        (actual === requested || actual.endsWith('/' + requested) || requested.endsWith('/' + actual)) &&
        (!file.bytes || !item.bytes || file.bytes === item.bytes)
      )
    })
    if (possible.length !== 1 || matched.has(possible[0])) return null
    matched.add(possible[0])
  }
  const resolved = [...matched]
  if (listing) {
    const reverse = resolveFolderFiles(resolved, listing)
    if (!reverse || reverse.some((file, i) => file !== wanted[i])) return null
  }
  return resolved
}

export function packDescription(pack) {
  const hint = { collection: 'Likely collection', season: 'Season pack', complete: 'Likely complete series' }[
    pack.kind
  ]
  const files =
    pack.count > 1 ? pack.count + ' files · ' + pack.videos + (pack.videos === 1 ? ' video' : ' videos') : ''
  return [hint, files].filter(Boolean).join(' · ') || (pack.indexed ? 'Multi-file' : 'Likely multi-file')
}
