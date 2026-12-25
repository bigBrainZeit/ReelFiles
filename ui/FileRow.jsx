import React from 'react'
import { Check, ScanLine, Play, Ellipsis, CloudDownload, Folder, FolderOpen, File } from 'lucide-react'
import { packDescription } from './packs.js'
import { lang, quality, variants, size, Spin } from './common.jsx'

function Tracks({ row, sub = false, selected }) {
  const tracks = sub ? row.subs : row.audio
  const codes = variants(tracks.map((t) => t.lang))
  if (selected) codes.sort((a, b) => Number(b === selected) - Number(a === selected))
  const title =
    tracks.map((t) => lang(t.lang) + (t.forced ? ' (forced)' : '')).join(', ') ||
    (row.evidence === 'inspected' ? 'None' : 'Unknown')
  if (!codes.length) return <span className="muted">{title}</span>
  return (
    <div className="langs" title={title + ' · ' + row.evidence}>
      {codes.slice(0, 2).map((code) => (
        <span key={code} className={code === selected ? 'selected' : undefined}>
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

export function FileRow({ row, actions, checkbox, filters }) {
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
        <Tracks row={row} selected={filters.audio} />
      </td>
      <td data-label="Subtitles">
        <Tracks row={row} sub selected={filters.subs} />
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
