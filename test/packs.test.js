import test from 'node:test'
import assert from 'node:assert/strict'
import { entry } from '../src/sources.js'
import { presets } from '../src/presets.js'
import { enrichResults } from '../ui/results.js'
import { baseFilters, matches } from '../ui/filter.js'
import { matchFiles } from '../ui/matching.js'
import { resolveFolderFiles } from '../ui/packs.js'

const movie = { type: 'movie', name: 'Fellowship', year: 2001, runtimeMinutes: 178 }
const series = { type: 'series', name: 'Show', season: 1, episode: 1, seasons: [0, 1, 2, 3] }
const source = { address: 'https://example.invalid/manifest.json', label: 'Test' }
const hash = 'a'.repeat(40)
const row = (raw) => entry(raw, source).data
const filter = (rows, pack, extra) => rows.filter((r) => matches(r, { ...baseFilters, pack, ...extra }))

test('folder selection uses unique paths and sizes instead of indexes or ambiguous basenames', () => {
  const first = { file: '/Show/S01/Pilot.mkv', bytes: 42 }
  const second = { file: '/Show/S02/Pilot.mkv', bytes: 45 }
  const sub = { file: '/Show/S02/cover.srt', bytes: 5 }
  const rows = [second, first, sub]
  const chosen = { file: 'S02\\Pilot.mkv', bytes: 45 }
  assert.deepEqual(resolveFolderFiles([chosen, { file: 'cover.srt' }], rows), [second, sub])
  for (const invalid of [
    [{ file: 'Pilot.mkv' }],
    [{ file: 'S03/Pilot.mkv' }],
    [{ file: 'S01/Pilot.mkv', bytes: 46 }],
    [chosen, { file: 'missing.mkv' }],
    [chosen, chosen],
  ])
    assert.equal(resolveFolderFiles(invalid, rows), null)
  assert.deepEqual(resolveFolderFiles([{ file: 'Pilot.mkv', bytes: 45 }], rows), [second])
  assert.equal(resolveFolderFiles([{ file: 'Pilot.mkv', estimatedBytes: 45 }], rows), null)
  assert.equal(resolveFolderFiles([second], [{ file: 'Pilot.mkv' }], rows), null)
  const direct = { file: 'Pilot.mkv', bytes: 45 }
  assert.deepEqual(resolveFolderFiles([second], [direct], rows), [direct])
})

test('collection filter uses the torrent title, keeps the selected film and separates file and pack sizes', () => {
  const file = 'Fellowship.2001.2160p.mkv'
  const rows = matchFiles(
    enrichResults(
      [
        row({
          title: 'Rings.Trilogy.2160p\n' + file + '\n👤 3 💾 1 GB ⚙️ Tracker',
          behaviorHints: { filename: file },
          fileIdx: 0,
          infoHash: hash,
        }),
        row({ filename: file, infoHash: hash, url: 'https://example.invalid/movie' }),
        row({ filename: file, fileIdx: 0, description: 'REPACK' }),
        row({ filename: file, fileIdx: 2 }),
        row({
          filename: file,
          description: 'Folder name: Rings Saga\nFolder bytes: 9000000000\nFile bytes: 3000000000',
        }),
        row({ filename: file, behaviorHints: { folderName: 'Fellowship', videoSize: 500, folderSize: 600 } }),
      ],
      movie,
    ),
    movie,
  )
  assert.deepEqual(
    filter(rows, 'collection').map((r) => r.fileIdx),
    [0, undefined, undefined],
  )
  assert.equal(filter(rows, 'multi').length, 5)
  assert.equal(filter(rows, 'multi', { term: 'saga', resolutions: [2160] }).length, 1)
  assert.equal(rows[0].release.confidence, 'Matched')
  assert.equal(rows[1].playable, true)
  assert.equal(rows[4].bytes, 3_000_000_000)
  assert.equal(rows[4].pack.bytes, 9_000_000_000)
  assert.equal(rows[5].pack.bytes, 600)
  assert.equal(rows[0].estimatedBitrate, undefined)
  assert.equal(rows[4].estimatedBitrate, Math.round((3_000_000_000 * 8) / (178 * 60)))
  assert.deepEqual(filter(rows, ''), rows)
})

test('estimate indexed file rates only when the size can be attributed to the movie', () => {
  const file = { filename: 'Fellowship.2001.mkv', fileIdx: 1, size: 3_000_000_000 }
  const rows = matchFiles(
    enrichResults(
      [
        row(file),
        row({ ...file, folderName: 'Rings Trilogy' }),
        row({ ...file, folderSize: file.size }),
        row({ ...file, files: [{ path: file.filename }, { path: 'Two Towers.mkv' }] }),
      ],
      movie,
    ),
    movie,
  )
  assert.ok(rows[0].estimatedBitrate > 0)
  assert.ok(rows.slice(1).every((r) => !r.estimatedBitrate))
})

test('count files separately from videos, exclude sidecars from video counts and keep facts on inspected files', () => {
  const file = 'Fellowship.2001.mkv'
  const files = [
    { path: file, size: 100 },
    { path: 'Subs/file.srt', size: 5 },
    { path: 'Other.mp4', size: 200 },
  ]
  const rows = enrichResults(
    [
      row({ filename: file, files: files.slice(0, 1) }),
      row({ filename: file, files: files.slice(0, 2) }),
      { ...row({ filename: file, files }), evidence: 'inspected' },
      row({ filename: file, files: [{ path: file }, { path: 'two.mkv' }] }),
    ],
    movie,
  )
  assert.equal(filter(rows, 'multi').length, 3)
  assert.equal(filter(rows, 'videos').length, 2)
  assert.deepEqual(rows[1].contents, { count: 2, videos: 1, bytes: 105 })
  assert.equal(rows[2].pack.bytes, 305)
  assert.equal(rows[3].pack.bytes, undefined)
  assert.equal(rows[2].bytes, 100)
  assert.equal(rows[2].evidence, 'inspected')
  const [partial] = enrichResults([row({ filename: file, fileIdx: 1, files: files.slice(0, 1) })], movie)
  assert.equal(partial.pack.indexed, true)
  assert.equal(partial.pack.bytes, undefined)
})

test('Complete distinguishes full runs from single seasons, partial runs and double episodes', () => {
  const names = [
    'Show.S01E01',
    'Show.Complete.Series',
    'Show.S01-S03',
    'Show.Seasons.1-2.Complete',
    'Show.S01.Complete',
    'Show.S01E01-E02.mkv',
    'Show.Season.1',
    'Show.All.Seasons',
    'Show.S01.5.1.AAC',
    'Show.S01.720.WEB',
    'Show 1-3. série',
    'Show 1. serie',
    'Show.S01 E01.Complete',
  ]
  const rows = enrichResults(
    names.map((folderName) => row({ filename: 'Show.S01E01.mkv', behaviorHints: { folderName } })),
    series,
  )
  assert.deepEqual(
    filter(rows, 'complete').map((r) => r.folderName),
    [names[1], names[2], names[7], names[10]],
  )
  assert.deepEqual(
    filter(rows, 'season').map((r) => r.folderName),
    [names[3], names[4], names[6], names[8], names[9], names[11]],
  )
  assert.equal(filter(rows, 'multi').length, 10)
  assert.equal(
    filter(enrichResults([row({ title: 'Show.S01-S03' })], { type: 'series' }), 'complete').length,
    0,
  )
  assert.equal(
    filter(enrichResults([row({ title: 'Show.S01.Complete' })], { ...series, seasons: [1] }), 'complete')
      .length,
    1,
  )
  assert.equal(
    filter(
      enrichResults([row({ filename: 'The.Twilight.Saga.Eclipse.2010.mkv' })], {
        ...movie,
        name: 'The Twilight Saga: Eclipse',
      }),
      'multi',
    ).length,
    0,
  )
})

test('a shared folder badge can open the source that supplied the file list', () => {
  const [first, second] = enrichResults(
    [
      row({ infoHash: hash, fileIdx: 0, filename: 'One.mkv' }),
      row({
        infoHash: hash,
        fileIdx: 1,
        filename: 'Two.mkv',
        files: [{ path: 'One.mkv' }, { path: 'Two.mkv' }],
      }),
    ],
    movie,
  )
  assert.equal(first.pack.listingId, second.id)
  assert.equal(first.pack.videos, 2)
})

test('SK/CZ fractional MiB lengths are estimates only when they agree with the reported total', () => {
  const sk = presets.find((p) => p.name === 'SK/CZ Torrents')
  const raw = {
    behaviorHints: { filename: 'One.mkv', videoSize: 1024 ** 3 },
    files: [
      { name: 'One.mkv', length: 600.25 },
      { name: 'Two.mkv', length: 423.75 },
    ],
  }
  const { data, files } = entry(raw, sk)
  assert.equal(data.bytes, 600.25 * 1024 ** 2)
  assert.equal(data.exactBytes, undefined)
  assert.equal(data.folderBytes, 1024 ** 3)
  assert.equal(files[1].estimatedBytes, 423.75 * 1024 ** 2)
  assert.equal(row(raw).folderBytes, undefined)
  assert.equal(entry({ ...raw, behaviorHints: { videoSize: 300 } }, sk).data.folderBytes, undefined)
})

test('raw add-on torrent metadata enables RD even for playable files without exposing magnet trackers', () => {
  const magnet = 'magnet:?xt=urn:btih:' + hash + '&tr=https://tracker.invalid/private'
  for (const raw of [
    { magnetUri: magnet },
    { behaviorHints: { magnetUrl: magnet } },
    { magnet: magnet },
    { clientResolve: { stream: { raw: { infoHash: hash, folderName: 'Rings Trilogy', folderSize: 500 } } } },
    { description: 'Info hash: ' + hash.toUpperCase() },
    { downloadUrl: magnet },
  ]) {
    const r = row({ ...raw, url: 'https://example.invalid/media' })
    assert(r.playable && r.addable)
    assert.equal(r.hash, hash)
    assert(!JSON.stringify(r).includes('tracker.invalid'))
  }
})
