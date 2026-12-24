import test from 'node:test'
import assert from 'node:assert/strict'
import { Debrid, fileVideo } from '../src/debrid.js'
import { cacheHint, infoHash, readTorrent, listedFiles } from '../src/torrents.js'
import { describe, inspected } from '../src/metadata.js'
import { withFileInfo } from '../src/fileInfo.js'
import { entry, getTorrent } from '../src/sources.js'
import { enrichResults } from '../ui/results.js'
import { matches, sorted, baseFilters as base } from '../ui/filter.js'

test('Slovak audio, filename and external subtitles cannot confirm embedded subtitles', () => {
  const row = describe(
    {
      name: '4K',
      behaviorHints: { filename: 'Film.SLK.HEVC.mkv', audioTracks: ['slo'] },
      subtitles: [{ lang: 'sk', url: 'https://test.invalid/file.srt' }],
    },
    'Test',
  )
  assert.equal(row.evidence, 'unknown')
  assert.equal(row.resolution, 2160)
  assert.equal(row.audio[0].lang, 'sk')
  assert.equal(matches(row, { ...base, subs: 'sk' }), true)
  assert.equal(matches(row, { ...base, subs: 'sk', unknown: false }), false)
})

test('forced, uncertain disposition, non-forced, unlabelled and absent tracks stay distinct', () => {
  const file = describe({ behaviorHints: { subtitleTracks: ['Slovak'] } }, 'Test')
  const probe = (...tracks) => ({
    ...file,
    ...inspected({
      media: { track: [{ '@type': 'Video' }, ...tracks.map((t) => ({ '@type': 'Text', ...t }))] },
    }),
  })
  const rows = [
    file,
    probe({ Language: 'slk', Forced: 'Yes' }),
    probe({ Language: 'slo', Forced: 'No' }),
    probe({ Language: 'und' }),
    probe(),
    probe({ Language: 'ces' }),
  ]
  const filter = { ...base, subs: 'sk', unknown: false }
  assert.deepEqual(
    rows.map((row) => matches(row, filter)),
    [true, true, true, false, false, false],
  )
  assert.deepEqual(
    rows.map((row) => matches(row, { ...filter, full: true, verified: true })),
    [false, false, true, false, false, false],
  )
})

test('default quality sort ranks resolution then format and bitrate with unknown resolution last', () => {
  const rows = [
    { file: 'Unknown', format: 'Remux', bitrate: 3e7 },
    { file: 'A', resolution: 1080, format: 'Remux' },
    { file: 'B', resolution: 2160, format: 'WEB-DL', bitrate: 2e7 },
    { file: 'C', resolution: 2160, format: 'BluRay' },
    { file: 'D', resolution: 2160, format: 'Remux' },
    { file: 'E', resolution: 2160, format: 'WEB-DL', bitrate: 3e7 },
    { file: 'F', resolution: 720, format: 'Remux' },
    { file: 'G', resolution: 2160, format: 'WEB-DL' },
  ]
  assert.deepEqual(
    sorted(rows).map((r) => r.file),
    ['D', 'C', 'E', 'B', 'G', 'A', 'F', 'Unknown'],
  )
  assert.equal(sorted(rows, { key: '', asc: false }), rows)
  assert.equal(sorted(rows, { key: 'bitrate', asc: false })[0].file, 'Unknown')
  assert.equal(rows[0].file, 'Unknown')
})

test('combine filters and keep missing sizes last in both directions', () => {
  const row = describe(
    { description: 'Film.Extended.1080p.WEB-DL.x264.mkv\n7.5 GB\nEmbedded subtitles: Slovak, Czech' },
    'Local',
  )
  assert.equal(
    matches(row, {
      ...base,
      subs: 'sk',
      resolutions: [1080],
      max: 8,
      format: 'WEB-DL',
      edition: 'extended',
      codec: 'AVC',
      term: 'film',
    }),
    true,
  )
  assert.equal(matches(row, { ...base, max: 7 }), false)
  for (const asc of [false, true])
    assert.equal(sorted([row, { bytes: 0 }, { bytes: 1024 }], { key: 'bytes', asc }).at(-1).bytes, 0)
})

test('AIOStreams formatter lines carry distinct dispositions and optional hash without confusing empty values', async () => {
  const { entry } = await import('../src/sources.js')
  const { formatter } = await import('../ui/formatter.js')
  const fields = [
    'Czech, Slovak, English',
    'Czech',
    'Slovak',
    'English',
    'a'.repeat(40),
    'realdebrid',
    'Cached',
    'source.mkv',
    'Movie Trilogy',
    '34567',
    '10001',
    '6510',
    '10560000',
    'Matroska',
    'HEVC',
    'WEB-DL',
    '2160p',
    'DV, HDR10',
    'TrueHD, Atmos',
    '7.1',
    'Group',
    'local',
  ]
  const description = 'Film.mkv\n' + formatter.replace(/\{[^}]+\}/g, () => fields.shift() ?? '')
  const { data, magnet } = entry(
    { description },
    { label: 'AIOStreams', address: 'https://example.invalid/manifest.json' },
    'movie/tt0120737',
  )
  assert.ok(magnet)
  assert.equal(data.rdCached, true)
  assert.equal(data.file, 'source.mkv')
  assert.equal(data.folderName, 'Movie Trilogy')
  assert.equal(data.folderBytes, 34567)
  assert.equal(data.bytes, 10001)
  assert.equal(data.duration, 6510)
  assert.equal(data.bitrate, 10560000)
  assert.equal(data.hdr, 'DV, HDR10')
  assert.equal(data.audioFormats, 'TrueHD, Atmos')
  assert.equal(data.channels, '7.1')
  assert.equal(data.group, 'Group')
  assert.equal(data.infoSource, 'local')
  assert.equal(data.evidence, 'reported')
  assert.deepEqual(
    data.subs.map((t) => [t.lang, t.forced]),
    [
      ['cs', false],
      ['sk', true],
      ['en', null],
    ],
  )
  assert.equal(data.audio[0].lang, 'en')
  assert.equal(describe({ description: 'Embedded subtitles: \nAudio tracks: Slovak' }).evidence, 'unknown')
})

test('direct Torrentio releases use provider statistics and preserve zero seeders', () => {
  const raw = {
    name: 'Torrentio\n4k',
    title: 'Example 4K (500MB)\n👤 0 💾 531.71 MB ⚙️ MagnetDL\n🇸🇰 / 🇨🇿',
    behaviorHints: { filename: 'Example.2160p.mkv' },
  }
  const row = describe(raw, 'Custom movies')
  assert.equal(row.indexer, 'MagnetDL')
  assert.equal(row.source, 'Custom movies')
  assert.equal(row.seeders, 0)
  assert.equal(row.bytes, Math.round(531.71 * 1024 ** 2))
  assert.equal(row.evidence, 'unknown')
  assert.equal(matches(row, { ...base, indexer: 'MagnetDL' }), true)
  assert.equal(matches(row, { ...base, indexer: 'EXT' }), false)
  const structured = describe(
    {
      ...raw,
      behaviorHints: { seeders: 25, indexer: 'EXT', videoSize: 123 },
    },
    'Torrentio',
  )
  assert.equal(structured.indexer, 'EXT')
  assert.equal(structured.bytes, 123)
  assert.equal(structured.seeders, 25)
  assert.deepEqual(sorted([row, structured], { key: 'seeders', asc: false }), [structured, row])
})

test('Peerflix shows its seeder count with or without a reported file size', () => {
  const row = describe({ name: 'Peerflix 4K', title: 'Example.mkv\n🇸🇰\n  👤 4 🌐 Peerflix' }, 'Peerflix')
  assert.equal(row.seeders, 4)
  assert.equal(row.bytes, 0)
  assert.equal(row.evidence, 'unknown')
  const sized = describe({ title: 'Example.mkv\n  👤 2 💾 642.04 MB 🌐 Peerflix' }, 'Custom')
  assert.equal(sized.indexer, 'Peerflix')
  assert.equal(sized.seeders, 2)
  assert.equal(sized.bytes, Math.round(642.04 * 1024 ** 2))
})

test('hash normalization covers base32 and rejects mismatched torrent metadata', async () => {
  assert.equal(infoHash('magnet:?xt=urn:btih:' + 'A'.repeat(32) + '&tr=private'), '0'.repeat(40))
  assert.equal(infoHash('C'.repeat(40)), 'c'.repeat(40))
  assert.equal(infoHash('bad'), undefined)
  await assert.rejects(
    readTorrent(
      Buffer.from('d4:infod6:lengthi8e4:name5:a.mkv12:piece lengthi16384e6:pieces20:12345678901234567890ee'),
      'c'.repeat(40),
    ),
    /did not match/,
  )
})

test('cache hints and filters distinguish service, library and unknown status', () => {
  assert.equal(cacheHint({ name: '[RD+] Torrentio' }), true)
  assert.equal(cacheHint({ name: '[RD download] Torrentio' }), false)
  assert.equal(cacheHint({ service: { id: 'realdebrid', cached: true } }), true)
  assert.equal(cacheHint({ name: 'TB+', behaviorHints: { cached: true } }), null)
  assert.equal(cacheHint({ name: 'RD' }), null)
  assert.equal(cacheHint({ description: 'Debrid cache: realdebrid Uncached' }), false)
  const row = describe({ name: 'Test' }, 'source')
  assert(matches(row, { ...base, cache: 'Unknown' }))
  assert(!matches({ ...row, cachedRD: false }, { ...base, cache: 'Unknown' }))
  assert(!matches({ ...row, cachedRD: true }, { ...base, library: true }))
  assert(matches({ ...row, match: { id: 'RD1' } }, { ...base, library: true }))
})

test('library matching checks later pages and prefers an already downloaded transfer', async () => {
  const client = new Debrid('test')
  const hash = 'A'.repeat(40)
  client.list = async (page) =>
    page === 1
      ? Array.from({ length: 100 }, (_, id) => ({ id: String(id), hash, status: 'downloading' }))
      : [{ id: 'later', hash, status: 'downloaded' }]
  assert.deepEqual((await client.matches())[hash.toLowerCase()], { id: 'later', status: 'downloaded' })
})

test('Nuvio-style results expose file identity and release hints separately from track evidence', async () => {
  const { entry } = await import('../src/sources.js')
  const resolve = {
    infoHash: 'a'.repeat(40),
    fileIdx: 0,
    filename: 'Episode.mkv',
    service: 'realdebrid',
    isCached: true,
    stream: {
      raw: {
        indexer: 'Original',
        size: 9000,
        folderSize: 80000,
        parsed: {
          codec: 'hevc',
          resolution: '2160p',
          quality: 'WEB-DL',
          hdr: ['DV', 'HDR10'],
          audio: ['TrueHD', 'Atmos'],
          channels: ['7.1'],
          languages: ['Slovak'],
          group: 'TEAM',
          bit_depth: '10bit',
        },
      },
    },
  }
  const { data } = entry(
    { clientResolve: resolve, subtitles: [{ lang: 'slk', url: 'https://example.invalid/private' }] },
    { address: 'https://example.invalid/manifest.json', label: 'test' },
    'movie/tt1234567',
  )
  assert.equal(data.fileIdx, 0)
  assert.equal(data.hash, resolve.infoHash)
  assert.equal(data.file, 'Episode.mkv')
  assert.equal(data.bytes, 9000)
  assert.equal(data.codec, 'HEVC')
  assert.equal(data.resolution, 2160)
  assert.equal(data.bitDepth, 10)
  assert.equal(data.rdCached, true)
  assert.equal(data.indexer, 'Original')
  assert.equal(data.languageHints, 'Slovak')
  assert.deepEqual(data.externalSubs, ['sk'])
  assert.deepEqual(data.audio, [])
  assert.deepEqual(data.subs, [])
  assert.equal(data.evidence, 'unknown')
  assert(!JSON.stringify(data).includes('private'))
  assert.equal(cacheHint({ clientResolve: { ...resolve, service: 'torbox' } }), null)
})

test('StremThru tracks follow a unique matching file and cannot replace a local inspection', () => {
  const media_info = {
    format: { n: 'mkv', dur: 120e9, br: 6500000 },
    video: { codec: 'hevc', w: 3840, h: 1600, hdr: ['HDR10'], bit_depth: 10 },
    subtitle: [{ lang: 'slk', forced: true, hearing_impaired: true, codec: 'subrip' }],
    audio: [{ lang: 'eng', codec: 'eac3', ch_layout: '5.1', default: true, sample_rate: 48000 }],
    private: 'hidden',
  }
  const files = listedFiles([
    { path: 'A/show.mkv', size: 888, media_info },
    { path: 'B/show.mkv', size: 777 },
    { path: 'B/other.mkv', size: 888 },
  ])
  assert(!JSON.stringify(files).includes('hidden'))
  const raw = describe({ filename: 'show.mkv', size: 888 }, 'Example')
  const row = withFileInfo(raw, files)
  assert.equal(row.duration, 120)
  assert.equal(row.bitrate, 6500000)
  assert.equal(row.resolution, 2160)
  assert.equal(row.evidence, 'reported')
  assert.equal(row.subs[0].lang, 'sk')
  assert(row.subs[0].forced && row.subs[0].sdh)
  assert.equal(row.audio[0].channels, '5.1')
  assert.equal(row.audio[0].sampleRate, 48000)
  assert(matches(row, { ...base, subs: 'sk', unknown: false }))
  assert(!matches(row, { ...base, subs: 'sk', unknown: false, full: true }))
  assert(!matches(row, { ...base, verified: true }))
  for (const other of [
    { ...raw, exactBytes: 777 },
    { ...raw, exactBytes: undefined },
    { ...raw, file: 'other.mkv' },
    { ...raw, evidence: 'inspected' },
  ])
    assert.equal(withFileInfo(other, files), other)
})

test('search automatically uses the matching inline file without opening a stream or promoting a sidecar', () => {
  const files = [
    {
      path: 'S1/show.mkv',
      size: 37,
      media_info: { subtitle: [{ lang: 'slk' }], video: { w: 1920, h: 1080 } },
    },
    { path: 'S2/show.mkv', size: 42, media_info: { subtitle: [{ lang: 'eng' }] } },
    { path: 'S1/show.srt', size: 7 },
  ]
  const source = { label: 'Embedded', address: 'https://example.invalid/manifest.json' }
  const result = (filename, size) =>
    entry({ behaviorHints: { filename, videoSize: size, files } }, source).data
  const row = result('show.mkv', 37)
  assert.equal(row.evidence, 'reported')
  assert.equal(row.infoSource, 'Add-on media info')
  assert.equal(row.dimensions, '1920 × 1080')
  assert.equal(row.playable, false)
  assert(matches(row, { ...base, subs: 'sk', unknown: false }))
  assert.equal(result('S2/show.mkv').subs[0].lang, 'en')
  assert.equal(result('S2/show.mkv').bytes, 42)
  for (const other of [
    result('show.mkv'),
    result('show.mkv', 99),
    result('S3/show.mkv'),
    result('S1/show.srt'),
  ])
    assert.equal(other.evidence, 'unknown')
})

test('torrent cache reports travel by hash while track evidence stays with the exact file', () => {
  const hash = 'a'.repeat(40)
  const baseRow = {
    ...describe({ filename: 'film.mkv' }, 'Unlabelled'),
    hash,
    fileIdx: 0,
    playable: false,
    id: 'stay',
    externalSubs: ['cs'],
  }
  const provider = {
    ...describe(
      { filename: 'film.mkv', size: 15, subtitleTracks: ['slk'], audioTracks: ['eng'] },
      'Source A',
    ),
    hash,
    fileIdx: 0,
    rdCached: true,
    id: 'other',
    playable: true,
  }
  const [unlabelled, otherEpisode, otherHash, noIndex] = enrichResults([
    baseRow,
    { ...baseRow, fileIdx: 1 },
    { ...baseRow, hash: 'b'.repeat(40) },
    { ...baseRow, fileIdx: undefined },
    provider,
  ])
  assert.equal(unlabelled.evidence, 'reported')
  assert.equal(unlabelled.subs[0].lang, 'sk')
  assert.equal(unlabelled.audio[0].lang, 'en')
  assert.equal(unlabelled.playable, false)
  assert.equal(unlabelled.id, 'stay')
  assert.deepEqual(unlabelled.externalSubs, ['cs'])
  assert.equal(otherEpisode.rdCached, true)
  assert.equal(otherEpisode.rdVia, 'Source A')
  assert.equal(otherHash.rdCached, undefined)
  for (const row of [otherEpisode, otherHash, noIndex]) assert.equal(row.evidence, 'unknown')
  const [conflict] = enrichResults([baseRow, provider, { ...provider, rdCached: false, exactBytes: 18 }])
  assert.equal(conflict.rdCached, undefined)
  assert.equal(conflict.evidence, 'unknown')
  const [disputed] = enrichResults([baseRow, provider, { ...provider, subs: [{ lang: 'de' }] }])
  assert.equal(disputed.evidence, 'unknown')
  assert.equal(disputed.rdCached, true)
  assert.equal(baseRow.evidence, 'unknown')
})

test('a successful inspection supersedes reported tracks for duplicates without assuming all pack entries match', () => {
  const hash = 'a'.repeat(40)
  const row = { ...describe({ filename: 'film.mkv', size: 10, subtitleTracks: ['slk'] }, 'First'), hash }
  const read = {
    ...row,
    source: 'Second',
    evidence: 'inspected',
    duration: 60,
    dimensions: '320 × 240',
    subs: [],
    audio: [],
  }
  const [same, different, approximate, unknownHash, confirmed] = enrichResults([
    row,
    { ...row, file: 'episode2.mkv' },
    { ...row, exactBytes: undefined },
    { ...row, hash: undefined },
    read,
  ])
  assert.equal(same.evidence, 'inspected')
  assert.equal(same.duration, 60)
  assert.deepEqual(same.subs, [])
  assert.equal(same.source, 'First')
  assert.equal(confirmed, read)
  const stale = { ...read, savedInspection: 100, subs: [{ lang: 'de' }] }
  const refreshed = enrichResults([read, stale])[1]
  assert.deepEqual(refreshed.subs, [])
  assert(!refreshed.savedInspection)
  assert(!matches(same, { ...base, subs: 'sk' }))
  for (const other of [different, approximate, unknownHash]) assert.equal(other.evidence, 'reported')
})

test('season packs suggest only a single unambiguous episode from each filename', () => {
  const video = 'series/tt0903747:1:1'
  assert.equal(fileVideo(video, 'Pack/Second.S01E02.mkv', 3), 'series/tt0903747:1:2')
  assert.equal(fileVideo(video, 'Special.s00e04.mkv', 2), 'series/tt0903747:0:4')
  for (const name of ['S01E02E03.mkv', 'S01E02-03.mkv', 'S01E01.S01E02.mkv', 'Extra.mkv', 'S01E02/Intro.mkv'])
    assert.equal(fileVideo(video, name, 3), '')
  assert.equal(fileVideo('movie/tt1254207', 'Trailer.mkv', 2), '')
})

test('measured QHD keeps its quality tier between HD and UHD', () => {
  const row = inspected({ media: { track: [{ '@type': 'Video', Width: 2560, Height: 1440 }] } })
  assert.equal(row.resolution, 1440)
  assert.equal(sorted([row, { resolution: 2160 }, { resolution: 1080 }])[1], row)
})

test('Prowlarr keeps a matching tracker magnet private and refuses mismatched hints', async () => {
  const infoHash = 'b'.repeat(40)
  const source = { kind: 'prowlarr', id: 's', address: 'https://example.invalid', label: 'Indexer' }
  const magnetUrl = 'magnet:?xt=urn:btih:' + infoHash + '&tr=https%3A%2F%2Ftracker.invalid%2Fsecret'
  const result = entry({ title: 'Pack', infoHash, magnetUrl, downloadUrl: source.address + '/file' }, source)
  assert.equal(await getTorrent(result, source), magnetUrl)
  assert.doesNotMatch(JSON.stringify(result.data), /secret|tracker/)
  const conflict = entry(
    { title: 'Pack', infoHash, magnetUrl: magnetUrl.replace(infoHash, 'c'.repeat(40)) },
    source,
  )
  assert.equal(await getTorrent(conflict, source), 'magnet:?xt=urn:btih:' + infoHash)
})
