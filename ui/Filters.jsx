import React from 'react'
import { SlidersHorizontal, ChevronDown } from 'lucide-react'
import { baseFilters, matchesPack } from './filter.js'
import { lang, quality, variants } from './common.jsx'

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

export function Filters({ rows, f, set, live, series }) {
  const values = (key) => variants([f[key], ...rows.map((r) => r[key])]).sort()
  const codes = (key) =>
    variants([f[key], ...rows.flatMap((row) => row[key].map((t) => t.lang))]).sort((a, b) =>
      lang(a).localeCompare(lang(b), 'en'),
    )
  const subtitles = codes('subs')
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
        {subtitles.length ? (
          <div className="chips">
            {subtitles.slice(0, 3).map((code) => (
              <button
                key={code}
                aria-pressed={f.subs === code}
                onClick={() => field('subs', f.subs === code ? '' : code)}
              >
                {lang(code)}
              </button>
            ))}
          </div>
        ) : (
          <small>No known subtitle languages.</small>
        )}
        {subtitles.length > 3 && (
          <Select
            label=""
            options={subtitles}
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
