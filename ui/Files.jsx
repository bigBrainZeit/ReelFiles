import React, { useState } from 'react'
import {
  SlidersHorizontal,
  Search,
  ChevronDown,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ScanLine,
  Play,
  Ellipsis,
  CloudDownload,
  Folder,
  FolderOpen,
  File,
  RefreshCw,
  Plus,
  RotateCw,
  TriangleAlert,
} from 'lucide-react'
import { Bulk, useSelection } from './Bulk.jsx'
import { AvailabilityBar } from './Availability.jsx'
import { baseFilters, defaultSort, matches, matchesPack, sorted, unknown } from './filter.js'
import { packDescription } from './packs.js'
import { InspectionBar } from './Inspection.jsx'
import { lang, quality, variants, size, Spin } from './common.jsx'
import './matching.css'

function Select({ label, options, value, change, format = (x) => x }) {
  return (
    <label className="select">
      {label}
      <span>
        <select
          aria-label={label || 'Embedded subtitle language'}
          value={value}
          onChange={(e) => change(e.target.value)}
        >
          <option value="">{label ? 'All' : 'All languages'}</option>
          {options.map((x) => (
            <option key={x} value={x}>
              {format(x)}
            </option>
          ))}
        </select>
        <ChevronDown />
      </span>
    </label>
  )
}

function ReleaseFilters({ rows, f, field, tick }) {
  const releases = rows.map((row) => row.release).filter(Boolean)
  if (!releases.length) return null
  const select = (key, label, property = key) => {
    const options = variants([f[key], ...releases.map((r) => r[property]?.toString())]).sort()
    return <Select label={label} options={options} value={f[key]} change={(v) => field(key, v)} />
  }
  const input = (key, label, type) => (
    <label className="select">
      {label}
      <input
        type={type}
        aria-label={label}
        min={type === 'number' ? 0 : undefined}
        step={key.endsWith('Mbps') ? 'any' : undefined}
        value={f[key]}
        onChange={(e) => field(key, e.target.value)}
      />
    </label>
  )
  return (
    <details
      className="release-filters"
      open={f.releaseOpen}
      onToggle={(e) => field('releaseOpen', e.currentTarget.open)}
    >
      <summary>Release filters</summary>
      <div>
        {select('confidence', 'Match confidence')}
        {select('releaseTitle', 'Release title', 'title')}
        {select('year', 'Release year')}
        {(f.season || f.episode || releases.some((r) => r.series || r.season != null)) && (
          <>
            {input('season', 'Season number', 'number')}
            {input('episode', 'Episode number', 'number')}
          </>
        )}
        {input('releasedFrom', 'Released from', 'date')}
        {input('releasedThrough', 'Released through', 'date')}
        <small>Dates come from matched movies and episodes.</small>
        {input('minMbps', 'Min Mbps', 'number')}
        {input('maxMbps', 'Max Mbps', 'number')}
        <small>Includes estimated bitrates.</small>
        {tick('includeMissing', 'Include missing metadata')}
      </div>
    </details>
  )
}

function PackFilters({ rows, series, value, change }) {
  const options = [
    ['multi', 'Multi-file'],
    ...(series
      ? [
          ['complete', 'Complete'],
          ['season', 'Season packs'],
        ]
      : [['collection', 'Collections']]),
    ['videos', 'Multiple videos'],
  ]
  return (
    <section className="pack-filters">
      <h4>Torrent contents</h4>
      <div className="chips">
        {options.map(([kind, label]) => {
          const count = rows.filter((row) => matchesPack(row, kind)).length
          if (!count && kind === 'videos' && value !== kind) return null
          return (
            <button
              key={kind}
              aria-label={label}
              aria-pressed={value === kind}
              onClick={() => change(value === kind ? '' : kind)}
            >
              {label} <span>{count}</span>
            </button>
          )
        })}
      </div>
      {value && (
        <small>
          {value === 'videos'
            ? 'At least two video files listed.'
            : value === 'multi'
              ? 'Includes likely packs and extra files such as subtitles.'
              : 'Based on release names. Check the files before starting a transfer.'}
        </small>
      )}
    </section>
  )
}

function Filters({ rows, f, set, live, series }) {
  const values = (key) => variants([f[key], ...rows.map((r) => r[key])]).sort()
  const codes = (key) =>
    variants(['sk', 'cs', 'en', f[key], ...rows.flatMap((row) => row[key].map((t) => t.lang))])
  function field(key, value) {
    set((prev) => (prev[key] === value ? prev : { ...prev, [key]: value }))
  }
  const tick = (key, label) => (
    <label className="check">
      <input type="checkbox" checked={f[key]} onChange={(e) => field(key, e.target.checked)} />
      {label}
    </label>
  )
  return (
    <aside>
      <div className="between">
        <h3>
          <SlidersHorizontal />
          Filters
        </h3>
        <button className="text" onClick={() => set(baseFilters)}>
          Reset
        </button>
      </div>
      {live && <PackFilters rows={rows} series={series} value={f.pack} change={(v) => field('pack', v)} />}
      <section>
        <h4>Embedded subtitles</h4>
        <div className="chips">
          {codes('subs')
            .slice(0, 3)
            .map((code) => (
              <button
                key={code}
                aria-pressed={f.subs === code}
                onClick={() => field('subs', f.subs === code ? '' : code)}
              >
                {lang(code)}
              </button>
            ))}
        </div>
        {codes('subs').length > 3 && (
          <Select
            label=""
            options={codes('subs')}
            format={lang}
            value={f.subs}
            change={(v) => field('subs', v)}
          />
        )}
        {tick('unknown', 'Include unknowns')}
        {tick('full', 'Exclude forced-only')}
        {tick('verified', 'Inspected files only')}
      </section>
      <ReleaseFilters rows={rows} f={f} field={field} tick={tick} />
      <section>
        <h4>Resolution</h4>
        {[...new Set([...f.resolutions, ...rows.map((r) => r.resolution)])]
          .sort((a, b) => b - a)
          .map((res) => {
            const active = f.resolutions.includes(res)
            return (
              <label className="check" key={res}>
                <input
                  type="checkbox"
                  checked={active}
                  onChange={() =>
                    field(
                      'resolutions',
                      active ? f.resolutions.filter((v) => v !== res) : [...f.resolutions, res],
                    )
                  }
                />
                {res === 2160
                  ? '4K UHD'
                  : res === 1080
                    ? '1080p Full HD'
                    : res === 720
                      ? '720p HD'
                      : quality(res)}
                <small>{rows.filter((r) => r.resolution === res).length}</small>
              </label>
            )
          })}
      </section>
      <section>
        <Select
          label="Audio language"
          options={codes('audio')}
          format={lang}
          value={f.audio}
          change={(v) => field('audio', v)}
        />
        {['source', 'indexer', 'codec', 'format', 'edition', 'hdr', 'channels'].map(
          (key) =>
            (!['indexer', 'hdr', 'channels'].includes(key) || values(key).length > 0) && (
              <Select
                key={key}
                label={key}
                value={f[key]}
                options={values(key)}
                change={(v) => field(key, v)}
              />
            ),
        )}
        <label className="select">
          Max size (GiB)
          <input
            type="number"
            min="0"
            placeholder="Any size"
            value={f.max}
            onChange={(e) => field('max', e.target.value)}
          />
        </label>
        {live && (
          <>
            {tick('ready', 'Playable links only')}
            {tick('library', 'In RD library')}
            <Select
              label="RD cache"
              options={['Cached', 'Uncached', 'Unknown']}
              value={f.cache}
              change={(v) => field('cache', v)}
            />
          </>
        )}
      </section>
    </aside>
  )
}

function Tracks({ row, sub = false }) {
  const tracks = sub ? row.subs : row.audio
  const codes = variants(tracks.map((t) => t.lang)).sort(
    (a, b) => (a === 'sk' ? -1 : 0) - (b === 'sk' ? -1 : 0),
  )
  const title =
    tracks.map((t) => lang(t.lang) + (t.forced ? ' (forced)' : '')).join(', ') ||
    (row.evidence === 'inspected' ? 'None' : 'Unknown')
  if (!codes.length) return <span className="muted">{title}</span>
  return (
    <div className="langs" title={title + ' · ' + row.evidence}>
      {codes.slice(0, 2).map((code) => (
        <span key={code} className={sub && code === 'sk' ? 'slovak' : ''}>
          {sub && row.evidence === 'inspected' && <Check />}
          {code.toUpperCase()}
          {sub && tracks.filter((t) => t.lang === code).every((t) => t.forced) ? '*' : ''}
        </span>
      ))}
      {codes.length > 2 && <small>+{codes.length - 2}</small>}
    </div>
  )
}

function FolderBadge({ row, actions }) {
  const { pack } = row
  const label =
    pack.videos > 0
      ? pack.videos + (pack.videos === 1 ? ' video' : ' videos')
      : pack.count > 1
        ? pack.count + ' files'
        : packDescription(pack)
  const total = size(pack.bytes, 2)
  const [amount, unit] = size(row.bytes, 2).split(' ')
  const part = total.endsWith(' ' + unit) ? amount : amount + ' ' + unit
  return (
    <div className="pack-label">
      <button
        aria-label={'Open folder · ' + label}
        title={'Open folder · ' + (pack.name || packDescription(pack))}
        onClick={() => (row.match ? actions.open(row.match.id, row) : actions.detail(row, true))}
      >
        <Folder />
        {label}
      </button>
      {pack.bytes > 0 && (
        <span>
          {row.bytes > 0 && row.bytes < pack.bytes
            ? (row.exactBytes ? '' : '≈') + part + ' of ' + total
            : total + ' total'}
        </span>
      )}
    </div>
  )
}

function FileRow({ row, actions, checkbox }) {
  const { detail, act, working } = actions
  return (
    <tr>
      <td className="filecell">
        <div className="pick-file">
          {checkbox(row)}
          <span className={'quality q' + row.resolution}>
            {row.resolution === 2160 ? '4K' : row.resolution ? quality(row.resolution) : <File />}
          </span>
          <div className="result-file">
            <button className="filename" onClick={() => detail(row)} title={row.file}>
              <span className="filenamebody">
                <strong>{row.file}</strong>
                <small>
                  {[
                    row.source,
                    row.indexer !== row.source && row.indexer,
                    row.seeders != null && row.seeders + (row.seeders === 1 ? ' seeder' : ' seeders'),
                    row.edition,
                    row.format,
                    row.codec,
                    row.hdr,
                    row.audioFormats,
                    row.channels,
                    row.rdCached == null &&
                      (row.cached === true ? 'Source cached' : row.cached === false ? 'Source uncached' : ''),
                    actions.inspection?.failed.has(row.id) &&
                      row.evidence !== 'inspected' &&
                      'Inspection unavailable',
                    row.savedInspection && 'Saved inspection',
                    row.category,
                  ]
                    .filter(Boolean)
                    .join('  ·  ')}
                </small>
                {row.release && (
                  <span className="release-info">
                    <span
                      className="release-match"
                      title={row.release.reason}
                      data-confidence={row.release.confidence}
                    >
                      {row.release.confidence}
                    </span>
                    {(row.bitrate || row.estimatedBitrate) > 0 && (
                      <span className="release-rate">
                        {((row.bitrate || row.estimatedBitrate) / 1e6).toLocaleString(undefined, {
                          maximumFractionDigits: 2,
                        })}
                        {' Mbps'}
                        {!row.bitrate && ' estimated'}
                      </span>
                    )}
                  </span>
                )}
                {(row.addable || row.cachedRD != null) && (
                  <span className={'rd-badge ' + (row.match || row.cachedRD === true ? 'good' : 'muted')}>
                    {row.rdLabel}
                    {!row.match &&
                      !row.live &&
                      row.cachedRD != null &&
                      ' · ' + (row.report?.cached ? 'StremThru' : row.rdVia || 'Source')}
                  </span>
                )}
              </span>
            </button>
            {row.pack && <FolderBadge row={row} actions={actions} />}
          </div>
        </div>
      </td>
      <td data-label="Size">{size(row.bytes)}</td>
      <td data-label="Audio">
        <Tracks row={row} />
      </td>
      <td data-label="Subtitles">
        <Tracks row={row} sub />
      </td>
      <td>
        <div className="actions">
          {working === row.id ? (
            <Spin />
          ) : (
            <>
              {row.playable && (
                <button
                  className="icon"
                  disabled={!!actions.inspection.active || !!working}
                  title={row.savedInspection ? 'Reinspect tracks' : 'Inspect tracks'}
                  aria-label={row.savedInspection ? 'Reinspect tracks' : 'Inspect tracks'}
                  onClick={() => act('inspect', row)}
                >
                  <ScanLine />
                </button>
              )}
              {row.playable && (
                <button
                  className="play icon"
                  disabled={!!working}
                  aria-label="Watch"
                  title="Watch"
                  onClick={() => act('watch', row)}
                >
                  <Play />
                </button>
              )}
              {actions.act && (
                <button
                  className="icon"
                  disabled={!!working}
                  title={row.match ? 'View transfer' : 'Add to Real-Debrid'}
                  aria-label={row.match ? 'View transfer' : 'Add to Real-Debrid'}
                  onClick={() => (row.match ? actions.open(row.match.id, row) : detail(row))}
                >
                  {row.match ? <FolderOpen /> : <CloudDownload />}
                </button>
              )}
              <button
                className="icon"
                onClick={() => detail(row)}
                title="File actions"
                aria-label="File actions"
              >
                <Ellipsis />
              </button>
            </>
          )}
        </div>
      </td>
    </tr>
  )
}

export function Files({
  preferences,
  retry,
  rows,
  status,
  reload,
  states = {},
  setup,
  actions,
  general = false,
  series = false,
}) {
  const [f, set] = useState(preferences.f || baseFilters),
    [sort, order] = useState(preferences.sort || defaultSort),
    [show, toggle] = useState(!!preferences.show)
  React.useLayoutEffect(() => {
    Object.assign(preferences, { f, sort, show })
  }, [f, sort, show, preferences])
  const data = sorted(
    rows.filter((row) => matches(row, f)),
    sort,
  )
  const selection = useSelection(data, preferences)
  const pending = Object.values(states).filter((s) => s.loading)
  const failed = Object.values(states).filter((s) => s.error)
  function th(key, title) {
    const active = sort.key === key
    return (
      <th aria-sort={active ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
        <button onClick={() => order({ key, asc: active ? !sort.asc : key === 'file' })}>
          {title}
          {active ? sort.asc ? <ArrowUp /> : <ArrowDown /> : <ArrowUpDown />}
        </button>
      </th>
    )
  }
  return (
    <div className={'workspace ' + (show ? 'show' : '')}>
      <Filters rows={rows} f={f} set={set} live={!!status} series={series} />
      <div className="comparison">
        <div className="toolbar">
          <h2>
            Files{' '}
            <span>
              {data.length}
              {data.length !== rows.length && ' / ' + rows.length}
            </span>
          </h2>
          <button className="mobile icon" aria-label="Filters" onClick={() => toggle(!show)}>
            <SlidersHorizontal />
          </button>
          <label className="quick">
            <Search />
            <input
              placeholder="Filter files…"
              value={f.term}
              onChange={(e) => set({ ...f, term: e.target.value })}
            />
          </label>
          <label className="sort">
            <ArrowUpDown />
            <select
              aria-label="Sort files"
              value={sort.key ? sort.key + (sort.asc ? '+' : '-') : ''}
              onChange={(e) => order({ key: e.target.value.slice(0, -1), asc: e.target.value.endsWith('+') })}
            >
              <option value="quality-">Quality ↓</option>
              <option value="">Source order</option>
              <option value="resolution-">Resolution ↓</option>
              <option value="resolution+">Resolution ↑</option>
              <option value="bytes-">Size ↓</option>
              <option value="bytes+">Size ↑</option>
              <option value="file+">Name A–Z</option>
              <option value="file-">Name Z–A</option>
              <option value="source+">Source</option>
              <option value="bitrate-">Bitrate ↓</option>
              <option value="duration-">Duration ↓</option>
              <option value="seeders-">Seeders ↓</option>
            </select>
            <ChevronDown />
          </label>
          {reload && (
            <button
              disabled={pending.length > 0}
              onClick={reload}
              className="icon bordered"
              title="Refresh files"
              aria-label="Refresh files"
            >
              <RefreshCw />
            </button>
          )}
        </div>
        {status && <AvailabilityBar status={status} rows={rows} />}
        <Bulk selection={selection} />
        {actions.inspection && <InspectionBar rows={rows} visible={data} inspection={actions.inspection} />}
        {pending.length > 0 && (
          <div className="hint">
            <Spin />
            Waiting for {pending.map((s) => s.label).join(', ')}…
          </div>
        )}
        {failed.map((s) => (
          <div className="error" key={s.id}>
            <TriangleAlert />
            {s.label} · {s.error}{' '}
            <button className="text" onClick={() => retry(s)}>
              Retry {s.label}
            </button>
          </div>
        ))}
        {f.subs && f.unknown && !f.verified && (
          <p className="hint">
            {data.filter(unknown).length} files with unknown tracks included. Uncheck “Include unknowns” for
            matches only.
          </p>
        )}
        {data.length > 0 ? (
          <>
            <table>
              <thead>
                <tr>
                  {th('file', 'File')}
                  {th('bytes', 'Size')}
                  <th>Audio</th>
                  <th>Embedded subs</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {data.map((row) => (
                  <FileRow checkbox={selection.checkbox} key={row.id} row={row} actions={actions} />
                ))}
              </tbody>
            </table>
            <p className="foot">
              * Forced only · A checkmark means the tracks were inspected. Open a file for all languages.
            </p>
          </>
        ) : (
          !pending.length && (
            <div className="empty">
              <Search />
              <h3>
                {rows.length
                  ? 'No files match your filters'
                  : !Object.keys(states).length
                    ? 'Connect a source'
                    : 'No files returned'}
              </h3>
              <p>
                {rows.length
                  ? 'Review the active filters or reset them to show every file.'
                  : general
                    ? 'All files searches across your enabled Prowlarr indexers.'
                    : 'Add or enable sources to see more results. Upstream filters still apply.'}
              </p>
              <button onClick={rows.length ? () => set(baseFilters) : setup}>
                {rows.length ? (
                  <>
                    <RotateCw />
                    Reset filters
                  </>
                ) : (
                  <>
                    <Plus />
                    Manage sources
                  </>
                )}
              </button>
            </div>
          )
        )}
      </div>
    </div>
  )
}
