const aliases = new Map()
const languages = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' })
for (const a of 'abcdefghijklmnopqrstuvwxyz') {
  for (const b of 'abcdefghijklmnopqrstuvwxyz') {
    const code = a + b
    const name = languages.of(code)
    if (name) {
      aliases.set(name.toLowerCase(), code)
      aliases.set(code, code)
    }
  }
}
for (const [code, names] of Object.entries({
  sk: ['slk', 'slo', 'slovenčina', 'slovensky'],
  cs: ['ces', 'cze', 'cz', 'čeština'],
  en: ['eng'],
  de: ['ger', 'deu'],
  es: ['spa'],
  fr: ['fre', 'fra'],
  it: ['ita'],
  tr: ['tur'],
  ru: ['rus'],
  uk: ['ukr'],
  pl: ['pol'],
  hu: ['hun'],
  fi: ['fin'],
  ja: ['jpn'],
  ko: ['kor'],
  zh: ['zho', 'chi'],
  pt: ['por'],
  nl: ['nld', 'dut'],
}))
  for (const name of names) aliases.set(name, code)

export function language(value) {
  const name = String(value || '')
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0]
  return aliases.get(name) || (/^[a-z]{3}$/.test(name) && name !== 'und' ? name : '')
}

const yes = (v) => ['1', 'yes', 'true'].includes(String(v).toLowerCase())
function tracks(items) {
  if (!Array.isArray(items)) return []
  return items.filter(Boolean).map((t) => {
    const flag = t.forced ?? t.Forced ?? t.isForced
    return {
      lang: language(typeof t === 'string' ? t : (t.Language ?? t.language ?? t.lang ?? t.languageCode)),
      forced: flag == null ? null : yes(flag),
      codec: String(t.Format ?? t.codec ?? ''),
      title: String(t.Title ?? t.title ?? ''),
      channels: String(t.ch_layout || t.Channels || t.channels || t.ch || ''),
      default: yes(t.Default ?? t.default),
      sdh: yes(t.hearing_impaired ?? t.hearingImpaired ?? t.ServiceKind === 'HI'),
      commentary: yes(t.commentary),
      bitrate: positive(t.BitRate ?? t.br ?? t.bitrate),
      sampleRate: positive(t.SamplingRate ?? t.sample_rate ?? t.sampleRate),
    }
  })
}

function positive(value) {
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? num : undefined
}

function labels(list) {
  return (Array.isArray(list) ? list : [list]).filter((x) => typeof x === 'string' && x.trim()).join(' · ')
}

function audioSummary(audio) {
  const channels = [...new Set(audio.map((t) => t.channels).filter(Boolean))].join(' · ')
  return channels ? { channels } : {}
}

function technical({ width, height, container, codec, depth, bitrate, duration, fps, hdr }) {
  const w = positive(width),
    h = positive(height)
  const fields = {
    resolution:
      w >= 7600
        ? 4320
        : w >= 3800
          ? 2160
          : w >= 2540 && (!h || h >= 1100)
            ? 1440
            : w >= 1900
              ? 1080
              : w >= 1260
                ? 720
                : h,
    dimensions: w && h ? w + ' × ' + h : undefined,
    codec: labels(codec),
    container: labels(container),
    bitDepth: positive(depth),
    bitrate: positive(bitrate),
    duration: positive(duration),
    fps: positive(fps),
    hdr: labels(hdr),
  }
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v))
}

export function stremThruInfo(wire) {
  if (!wire || typeof wire !== 'object') return
  const { video = {}, format = {} } = wire
  const data = technical({
    width: video?.w,
    height: video?.h,
    codec: video?.codec,
    depth: video?.bit_depth,
    hdr: video?.hdr,
    container: format?.n,
    bitrate: format?.br,
    duration: format?.dur / 1e9,
  })
  const audio = tracks(wire.audio),
    subs = tracks(wire.subtitle)
  if (audio.length) Object.assign(data, { audio }, audioSummary(audio))
  if (subs.length) data.subs = subs
  if (Object.keys(data).length) return data
}

export function inspected(result) {
  const list = result?.media?.track
  if (!list?.some((t) => t['@type'] === 'Video')) throw Error('Video tracks unavailable')
  const video = list.find((t) => t['@type'] === 'Video')
  const general = list.find((t) => t['@type'] === 'General') || {}
  const subs = tracks(list.filter((t) => t['@type'] === 'Text'))
  const audio = tracks(list.filter((t) => t['@type'] === 'Audio'))
  return {
    subs,
    audio,
    evidence: 'inspected',
    ...audioSummary(audio),
    ...technical({
      width: video.Width,
      height: video.Height,
      codec: video.Format,
      container: general.Format,
      depth: video.BitDepth,
      bitrate: general.OverallBitRate,
      duration: general.Duration || video.Duration,
      fps: video.FrameRate || general.FrameRate,
      hdr: video.HDR_Format_Commercial || video.HDR_Format,
    }),
    infoSource: 'Local MediaInfo',
  }
}

function formattedTracks(detail) {
  const values = (name) =>
    detail
      .split('\n')
      .find((line) => line.toLowerCase().startsWith(name + ':'))
      ?.slice(name.length + 1)
      .split(/[,|/]/)
      .map((s) => s.trim())
      .filter(Boolean) || []
  const marked = [
    ...values('non-forced tracks').map((lang) => ({ lang, forced: false })),
    ...values('forced tracks').map((lang) => ({ lang, forced: true })),
  ]
  const others = values('embedded subtitles').filter(
    (value) => !marked.some((t) => language(t.lang) === language(value)),
  )
  return { subs: [...marked, ...others], audio: values('audio tracks') }
}

function bytesFrom(text) {
  const match = text.match(/(\d+(?:[.,]\d+)?)\s*([KMGT])i?B\b/i)
  return match
    ? Math.round(Number(match[1].replace(',', '.')) * 1024 ** ('KMGT'.indexOf(match[2].toUpperCase()) + 1))
    : 0
}

export function describe(raw, source) {
  const h = raw.behaviorHints || {}
  const detail = String(raw.description || raw.title || '').trim()
  const resolve = raw.clientResolve || {}
  const stream = resolve.stream?.raw || {}
  const parsed = stream.parsed || {}
  const lines = detail.split('\n')
  const field = (name) =>
    lines
      .find((line) => line.startsWith(name + ':'))
      ?.slice(name.length + 1)
      .trim() || ''
  const stats = detail.match(/^\s*👤\s*(\d+)\s*(?:💾\s*([^⚙🌐\n]+))?(?:⚙\uFE0F?|🌐)\s*(.+)$/mu)
  const file = String(
    h.filename ||
      raw.filename ||
      resolve.filename ||
      stream.filename ||
      field('Media filename') ||
      lines[0] ||
      raw.name ||
      'Unnamed result',
  ).trim()
  const text = [
    file,
    raw.name,
    h.folderName,
    parsed.resolution,
    parsed.quality,
    parsed.codec,
    stream.torrentName,
    detail,
  ].join(' ')
  const res = text.match(/\b(4320|2160|1440|1080|720|576|480)[pi]?\b/i)
  const codec = [
    ['HEVC', /\b(?:[xh][. ]?265|hevc)\b/i],
    ['AVC', /\b(?:[xh][. ]?264|avc)\b/i],
    ['AV1', /\bav1\b/i],
    ['VP9', /\bvp9\b/i],
  ].find(([, re]) => re.test(text))
  const format = [
    ['Remux', /remux/i],
    ['BluRay', /blu[ .-]?ray|bd[ .-]?rip/i],
    ['WEB-DL', /web[ .-]?dl/i],
    ['WEBRip', /webrip/i],
    ['HDTV', /hdtv/i],
    ['DVD', /dvd/i],
  ].find(([, re]) => re.test(text))
  const edition = text.match(
    /extended|theatrical|director['’]?s[ ._-]cut|remastered|uncut|special[ ._-]edition/i,
  )?.[0]
  const formatted = formattedTracks(detail)
  const subs = tracks(h.subtitleTracks ?? raw.subtitleTracks ?? h.embeddedSubtitles ?? formatted.subs)
  const measured = stremThruInfo(h.media_info || raw.media_info)
  const fileIdx = raw.fileIdx ?? h.fileIdx ?? resolve.fileIdx ?? stream.fileIdx
  const folderName = [
    h.folderName,
    raw.folderName,
    raw.torrentName,
    stream.folderName,
    stream.torrentName,
    field('Folder name'),
  ].find((name) => typeof name === 'string' && name.trim())
  const exactBytes = positive(h.videoSize || raw.size || stream.size || field('File bytes'))
  const audioFormats =
    labels(parsed.audio) ||
    field('Audio formats') ||
    [
      ...new Set(
        text.match(
          /\b(?:Atmos|TrueHD|DTS[- .]?HD(?:[- .]?MA)?|DTS:X|DTS|FLAC|AAC|EAC3|AC3|DDP)(?=[^a-z]|$)/gi,
        ),
      ),
    ].join(' · ')
  const channels =
    labels(parsed.channels) || field('Channel layout') || text.match(/\b(?:7\.1(?:\.4)?|5\.1|2\.0)\b/)?.[0]
  return {
    file,
    source,
    folderName: folderName?.trim(),
    folderBytes: positive(h.folderSize || raw.folderSize || stream.folderSize || field('Folder bytes')),
    fileIdx: Number.isInteger(fileIdx) && fileIdx >= 0 ? fileIdx : undefined,
    exactBytes,
    container: field('Container') || file.match(/\.(mkv|mp4|avi|webm|mov|flac|m4v|ts|m2ts)$/i)?.[1],
    duration: positive(field('Duration seconds')),
    bitrate: positive(field('Bitrate bps')),
    bitDepth: positive(parseInt(parsed.bit_depth)) || positive(text.match(/\b(8|10|12)[. -]?bit\b/i)?.[1]),
    audioFormats,
    channels,
    group: labels(parsed.group) || field('Release group'),
    infoSource: measured ? 'Add-on media info' : field('Media info source'),
    languageHints: labels(parsed.languages),
    externalSubs: Array.isArray(raw.subtitles)
      ? raw.subtitles.filter((s) => s?.url).map((s) => language(s.lang))
      : [],
    detail,
    indexer: String(h.indexer || raw.indexer || stream.indexer || stats?.[3].trim() || ''),
    bytes: exactBytes || bytesFrom(stats?.[2] || text),
    resolution: res ? Number(res[1]) : /\b(uhd|4k)\b/i.test(text) ? 2160 : 0,
    codec: codec?.[0] || labels(parsed.codec) || field('Video codec'),
    format: format?.[0] || labels(parsed.quality) || field('Source quality'),
    edition: edition?.replace(/[._-]/g, ' ').toLowerCase() || labels(parsed.edition),
    hdr:
      labels(parsed.hdr) ||
      field('Visual tags') ||
      (/\b(?:dv|dovi|dolby[ .]?vision)\b/i.test(text)
        ? 'Dolby Vision'
        : /\bhdr10\+/i.test(text)
          ? 'HDR10+'
          : /\bhdr10/i.test(text)
            ? 'HDR10'
            : /\bhdr/i.test(text)
              ? 'HDR'
              : ''),
    cached: typeof h.cached === 'boolean' ? h.cached : null,
    seeders: h.seeders ?? raw.seeders ?? (stats ? Number(stats[1]) : null),
    audio: tracks(h.audioTracks ?? raw.audioTracks ?? formatted.audio),
    subs,
    ...measured,
    evidence: (measured?.subs || subs).some((t) => t.lang) ? 'reported' : 'unknown',
  }
}
