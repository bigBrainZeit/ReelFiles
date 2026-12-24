function normalize(value) {
  return String(value || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\p{M}'’]/gu, '')
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

const partNumbers = [
  ['1', 'one', 'i'],
  ['2', 'two', 'ii'],
  ['3', 'three', 'iii'],
  ['4', 'four', 'iv'],
  ['5', 'five', 'v'],
  ['6', 'six', 'vi'],
  ['7', 'seven', 'vii'],
  ['8', 'eight', 'viii'],
  ['9', 'nine', 'ix'],
  ['10', 'ten', 'x'],
]

function titleVariants(name) {
  const part = name.match(/\b(?:part|chapter) (\w+)$/)?.[1]
  const numbers = part && partNumbers.find((forms) => forms.includes(part))
  return numbers ? numbers.map((number) => name.slice(0, -part.length) + number) : [name]
}

const tags =
  /\b(?:4320p?|2160p?|1440p?|1080[pi]?|720p?|576[pi]|480p|4k|uhd|hdr(?:10)?|[xh] ?26[45]|hevc|av1|web ?(?:dl|rip)|blu ?ray|remux|hdtv|dvd(?:rip)?|extended|directors cut|theatrical|remastered|uncut|special edition|complete|collection|pack|trilogy)\b/
const yearToken = /\b(?:18[89]\d|19\d\d|20\d\d)\b/
const numbering = /\b(?:s(?:easons?)? ?(\d{1,3})(?: ?e(?:pisode)? ?(\d{1,4}))?|(\d{1,2})x(\d{1,4}))(?=\b|e\d)/
const generic =
  /^(?:unnamed result|untitled|file|video|episode|movie|unknown|sample|tt\d+|[a-f0-9]{16,}|\d+)$/

function parse(file, names) {
  const basename = file
    .split(/[\\/]/)
    .at(-1)
    .replace(/\.(mkv|mp4|avi|webm|mov|m4v|ts|m2ts)$/i, '')
  const cleaned = basename.replace(/^(?:\[[^\]]+\]\s*)+(.+)/, '$1')
  const text = normalize(cleaned)
  const marker = text.match(numbering)
  const season = marker && Number(marker[1] ?? marker[3])
  const episode = marker && (marker[2] ?? marker[4]) != null ? Number(marker[2] ?? marker[4]) : null
  const rest = marker ? text.slice(marker.index + marker[0].length) : ''
  const endSeason = Number(rest.match(/^ s(\d{1,3})\b/)?.[1])
  const endEpisode = Number(
    rest.match(/^ ?e(\d{1,4})\b/)?.[1] ?? cleaned.match(/\b(?:s\d+e\d+|\d+x\d+)\s*[-–]\s*(\d{1,4})\b/i)?.[1],
  )
  const lastSeason = episode == null && endSeason > season ? endSeason : null
  const lastEpisode = episode != null && endEpisode > episode ? endEpisode : null
  const prefix = text.slice(0, marker?.index).trim()
  // Keep date-like numbers inside the actual title, e.g. Blade Runner 2049.
  const known = names.find((name) => prefix === name || prefix.startsWith(name + ' ')) || ''
  const tail = prefix.slice(known.length)
  const year = Number(tail.match(yearToken)?.[0]) || null
  const label = tail.split(tags, 1)[0].split(yearToken, 1)[0]
  const name = (known + label).trim()
  const title = names.includes(name) || !generic.test(name) ? name : ''
  const pack =
    /\b(?:complete|collection|pack|trilogy)\b/.test(text.slice(known.length)) ||
    (season != null && (episode == null || lastEpisode != null))
  const extra = /\b(?:sample|trailer|featurette)\b/.test(text.slice(known.length))
  return { title, year, season, episode, lastSeason, lastEpisode, pack, extra }
}

export function inRange(value, first, last) {
  return Number(value) >= first && Number(value) <= (last ?? first)
}

function compare(release, selected, names, info) {
  const { title, year, season, episode, lastSeason, lastEpisode, pack, extra } = release
  const mismatch = (reason) => ({ confidence: 'Mismatch', reason })
  const possible = (reason) => ({ confidence: 'Possible match', reason })
  const unknown = { confidence: 'Unknown', reason: 'No recognizable title to compare.' }
  const expectedYear = Number(String(selected.year || selected.released || '').match(yearToken)?.[0])
  if (extra) return mismatch('The filename identifies a sample, trailer or featurette.')
  if (selected.type === 'movie') {
    if (season != null) return mismatch('The filename identifies a series season.')
    if (year && expectedYear && year !== expectedYear)
      return mismatch('The filename says ' + year + ', expected ' + expectedYear + '.')
  } else {
    if (season != null && selected.season != null && !inRange(selected.season, season, lastSeason))
      return mismatch('The filename does not include season ' + selected.season + '.')
    if (episode != null && selected.episode != null && !inRange(selected.episode, episode, lastEpisode))
      return mismatch('The filename does not include episode ' + selected.episode + '.')
  }
  if (!title || !names.length) return unknown
  if (!names.includes(title)) {
    const prefix = names.find((name) => title.startsWith(name + ' '))
    if (prefix && !/^(?:part |chapter )?(?:[ivx]+|\d+|one|two|three)\b/.test(title.slice(prefix.length + 1)))
      return possible('The title matches only part of the filename.')
    if (!prefix && !year && season == null) return unknown
    return mismatch('“' + title + '” differs from the selected title and its known names.')
  }
  if (pack) return possible('The title matches a pack. Check the individual files.')
  if (selected.type === 'movie') {
    if (!year || !expectedYear) return possible('The title matches, but the year is unconfirmed.')
    return { confidence: 'Matched', reason: 'Title and year match.', date: info.released }
  }
  if (season == null || episode == null || selected.season == null || selected.episode == null)
    return possible('The title matches, but the season or episode is unconfirmed.')
  if (year && expectedYear && year !== expectedYear && year !== Number(info?.released?.slice(0, 4)))
    return possible('The episode matches, but its year is unconfirmed.')
  return { confidence: 'Matched', reason: 'Title, season and episode match.', date: info?.released }
}

function estimate(row, release, info) {
  if (row.bitrate || !(row.bytes > 0) || release.pack || release.confidence === 'Mismatch') return
  if (row.pack) {
    const { bytes, count, kind } = row.pack
    const indexedOnly = row.fileIdx != null && !kind && !count && !bytes
    if (!row.exactBytes || (!indexedOnly && !(bytes > row.exactBytes))) return
  }
  if (row.hasFiles && row.fileIdx == null && (!row.container || !row.exactBytes)) return
  let seconds = row.duration
  let basis = 'file duration'
  if (!(seconds > 0)) {
    if (release.confidence !== 'Matched' || !(info?.runtimeMinutes > 0)) return
    seconds = info.runtimeMinutes * 60
    basis = (release.series ? 'episode' : 'movie') + ' runtime (' + info.runtimeMinutes + ' min)'
  }
  const rate = Math.round((row.bytes * 8) / seconds)
  if (Number.isFinite(rate) && rate > 0) return { estimatedBitrate: rate, estimateBasis: basis }
}

export function matchFiles(rows, selected) {
  if (!['movie', 'series'].includes(selected?.type)) return rows
  const names = [selected.name, selected.originalName, ...(selected.aliases || [])]
    .map(normalize)
    .filter((name) => name && !/^tt\d+$/.test(name))
    .flatMap(titleVariants)
    .sort((a, b) => b.length - a.length)
  const series = selected.type === 'series'
  const episode = selected.episodeInfo
  const sameEpisode =
    episode &&
    Number(selected.season) === Number(episode.season) &&
    Number(selected.episode) === Number(episode.episode)
  const info = !series ? selected : sameEpisode ? episode : undefined
  return rows.map(({ estimatedBitrate, estimateBasis, ...row }) => {
    const parsed = parse(row.file || '', names)
    const release = { ...parsed, ...compare(parsed, selected, names, info), series }
    return { ...row, release, ...estimate(row, release, info) }
  })
}
