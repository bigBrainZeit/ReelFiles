import test from 'node:test'
import assert from 'node:assert/strict'
import { describe } from '../src/metadata.js'
import { matchFiles } from '../ui/matching.js'
import { baseFilters, matches, sorted } from '../ui/filter.js'

const movie = {
  type: 'movie',
  name: 'Dune',
  year: 2021,
  aliases: ['Duna', 'Дюна'],
  released: '2021-09-15',
  runtimeMinutes: 155,
}
const series = {
  type: 'series',
  name: 'Dark',
  season: 2,
  episode: 3,
  year: 2017,
  runtimeMinutes: 50,
  episodeInfo: { season: 2, episode: 3, released: '2019-06-21', runtimeMinutes: 60 },
}
const result = (filename, fields) => ({
  ...describe({ behaviorHints: { filename, videoSize: 9_300_000_000 } }, 'Test'),
  ...fields,
})
const filtered = (rows, fields) => rows.filter((row) => matches(row, { ...baseFilters, ...fields }))

test('movies distinguish remakes, sequels and unknown filenames without losing rows or RD information', () => {
  const match = { id: 'existing' }
  const sources = [
    result('Dune (2021) [2160p].mkv', { match }),
    result('Dune.1984.1080p.mkv'),
    result('Dune.Part.Two.2024.1080p.mkv'),
    result('Dune.Part.Two.2021.mkv'),
    result('Dune.2.2021.mkv'),
    result('Dune.1080p.mkv'),
    result('Unnamed result', { video: 'movie/tt1160419', detail: 'Dune 2021' }),
    result('Dune.2021.TRAILER.mp4'),
  ]
  const rows = matchFiles(sources, movie)
  assert.deepEqual(
    rows.map((r) => r.release.confidence),
    ['Matched', 'Mismatch', 'Mismatch', 'Mismatch', 'Mismatch', 'Possible match', 'Unknown', 'Mismatch'],
  )
  assert.ok(rows.every((r) => r.release.reason))
  assert.equal(rows[0].match, match)
  assert.deepEqual(filtered(rows), rows)
  assert.equal(matchFiles(sources, { type: 'general' }), sources)
  assert.equal(matchFiles(sources), sources)
  assert.equal(sources[0].release, undefined)
})

test('part and chapter numbers match known aliases without conflating sequels or hiding the release title', () => {
  const selected = { ...movie, aliases: ['Dune: Part One'] }
  const rows = matchFiles(
    [
      'Dune.Part.1.2021.mkv',
      'Dune.Part.I.2021.mkv',
      'Dune.Part.One.2021.mkv',
      'Dune.Part.II.2021.mkv',
      'Dune.Part.1.1984.mkv',
      'Dune.Part.1.Collection.2021',
      'Dune.Part.1.mkv',
      'Dune.Chapter.1.2021.mkv',
    ].map((file) => result(file)),
    selected,
  )
  assert.deepEqual(filtered(rows, { confidence: 'Matched' }), rows.slice(0, 3))
  assert.deepEqual(filtered(rows, { releaseTitle: 'dune part 1', year: '2021', confidence: 'Matched' }), [
    rows[0],
  ])
  assert.deepEqual(filtered(rows, { confidence: 'Mismatch' }), [rows[3], rows[4], rows[7]])
  assert.deepEqual(filtered(rows, { confidence: 'Possible match' }), [rows[5], rows[6]])
  assert.equal(rows[5].estimatedBitrate, undefined)
  assert.equal(matchFiles([rows[0]], movie)[0].release.confidence, 'Mismatch')
  const [chapter] = matchFiles([result('It.Chapter.Two.2019.mkv')], {
    ...movie,
    name: 'It Chapter II',
    year: 2019,
  })
  assert.equal(chapter.release.confidence, 'Matched')
})

test('localized, original, accented and numeric names preserve year evidence', () => {
  const matches = [
    ['[GROUP] Дюна (2021) 4K.mp4', movie],
    ['Duna.2021.2160p.mkv', movie],
    [
      'Le.Fabuleux.Destin.dAmelie.Poulain.2001.mkv',
      { ...movie, year: 2001, originalName: 'Le fabuleux destin d’Amélie Poulain' },
    ],
    ['Blade.Runner.2049.2017.mkv', { ...movie, name: 'Blade Runner 2049', year: 2017 }],
    ['1917.2019.1080p.mkv', { ...movie, name: '1917', year: 2019 }],
  ]
  for (const [file, selected] of matches) {
    const [row] = matchFiles([result(file)], selected)
    assert.equal(row.release.confidence, 'Matched', file)
    assert.equal(row.release.year, selected.year)
  }
})

test('episodes distinguish exact files, wrong seasons, wrong episodes and inclusive pack ranges', () => {
  const rows = matchFiles(
    [
      'Dark.S02E03.1080p.mkv',
      'Dark.2019.2x03.WEB-DL.mkv',
      'Dark.S02E04.mkv',
      'Dark.S01.Complete',
      'Dark.Season.2',
      'Dark.S02E01-E05',
      'Dark.S01-S03',
      'Dark.S02E03E04',
      'S02E03.1080p.mkv',
    ].map((file) => result(file)),
    series,
  )
  assert.deepEqual(
    rows.map((r) => r.release.confidence),
    [
      'Matched',
      'Matched',
      'Mismatch',
      'Mismatch',
      'Possible match',
      'Possible match',
      'Possible match',
      'Possible match',
      'Unknown',
    ],
  )
  assert.equal(rows[0].release.date, '2019-06-21')
  assert.equal(rows[0].estimatedBitrate, 20_666_667)
  assert.ok(rows.slice(2).every((r) => !r.estimatedBitrate && !r.release.date))
  assert.deepEqual(filtered(rows, { season: '2', episode: '3' }), [
    rows[0],
    rows[1],
    rows[5],
    rows[7],
    rows[8],
  ])
  assert.equal(filtered(rows, { season: '2', episode: '3', includeMissing: true }).length, 7)
  const [changed] = matchFiles([result('Dark.S02E04.mkv')], { ...series, episode: 4 })
  assert.equal(changed.estimatedBitrate, undefined)
  assert.equal(changed.release.date, undefined)
  const [range] = matchFiles([result('Dark.2017.S02E03.mkv')], { ...series, year: '2017–2020' })
  assert.equal(range.release.confidence, 'Matched')
})

test('audio tags and resolution do not extend or reverse episode ranges', () => {
  const [audio, sd, range] = matchFiles(
    [result('Dark.S02E10.5.1.WEB-DL.mkv'), result('Dark.S02E10.720.mkv'), result('Dark.S02E09-11.mkv')],
    { ...series, episode: 10 },
  )
  assert.equal(audio.release.confidence, 'Matched')
  assert.equal(sd.release.lastEpisode, null)
  assert.equal(range.release.lastEpisode, 11)
  assert.equal(range.release.confidence, 'Possible match')
})

test('bitrate is estimated only for credible file sizes and durations, with measured data taking precedence', () => {
  const rows = matchFiles(
    [
      result('Dune.2021.mkv'),
      result('Dune.2021.mkv', { duration: 4650 }),
      result('Dune.2021.mkv', { bitrate: 12_000_000 }),
      result('Dune.2021', { hasFiles: true }),
      result('Dune.2021.Collection'),
      result('Dune.1984.mkv', { duration: 9000 }),
      result('Dune.2021.mkv', { bytes: 0 }),
    ],
    movie,
  )
  assert.equal(rows[0].estimatedBitrate, 8_000_000)
  assert.match(rows[0].estimateBasis, /movie runtime/)
  assert.equal(rows[1].estimatedBitrate, 16_000_000)
  assert.equal(rows[1].estimateBasis, 'file duration')
  assert.equal(rows[2].bitrate, 12_000_000)
  assert.ok(rows.slice(2).every((r) => !r.estimatedBitrate))
  const [inspected] = matchFiles([{ ...rows[0], bitrate: 10_000_000, evidence: 'inspected' }], movie)
  assert.equal(inspected.estimatedBitrate, undefined)
  assert.equal(inspected.bitrate, 10_000_000)
  assert.deepEqual(sorted(rows, { key: 'bitrate', asc: false }).slice(0, 3), [rows[1], rows[2], rows[0]])
  assert.deepEqual(sorted(rows).slice(0, 3), [rows[1], rows[2], rows[0]])
  assert.deepEqual(filtered(rows, { minMbps: '8', maxMbps: '12' }), [rows[0], rows[2]])
})

test('release filters combine parsed facts, trusted dates, unknowns, existing filters and reset', () => {
  const rows = matchFiles(
    [
      result('Dune.2021.Extended.1080p.mkv'),
      result('Duna.2021.mkv', { bitrate: 20_000_000 }),
      result('Dune.1984.mkv'),
      result('file.mkv', { publishDate: '2000-01-01' }),
    ],
    movie,
  )
  assert.deepEqual(filtered(rows, { releaseTitle: 'dune', year: '2021', edition: 'extended' }), [rows[0]])
  assert.deepEqual(filtered(rows, { confidence: 'Unknown' }), [rows[3]])
  assert.deepEqual(filtered(rows, { year: '2021', includeMissing: true }), [rows[0], rows[1], rows[3]])
  assert.deepEqual(
    filtered(rows, { releasedFrom: movie.released, releasedThrough: movie.released }),
    rows.slice(0, 2),
  )
  assert.deepEqual(filtered(rows, { releasedThrough: '2001-01-01' }), [])
  assert.deepEqual(filtered(rows, { releasedFrom: '2022-01-01', includeMissing: true }), rows.slice(2))
  assert.deepEqual(filtered(rows, { minMbps: '10', includeMissing: true }), rows.slice(1))
  assert.deepEqual(filtered(rows), rows)
})
