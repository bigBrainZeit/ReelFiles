import React, { useState } from 'react'
import { ExternalLink, Play, ScanLine, CloudDownload, FolderOpen } from 'lucide-react'
import { DownloadButton } from './Downloads.jsx'
import { TorrentPreview } from './Availability.jsx'
import { packDescription } from './packs.js'
import { api, ErrorNote, Spin, Modal, size, lang, quality } from './common.jsx'
import { FolderActions, CastButton, castAction } from './FolderActions.jsx'

function runtime(seconds) {
  const n = Math.round(seconds)
  const pad = (x) => String(x).padStart(2, '0')
  return (n >= 3600 ? Math.floor(n / 3600) + ':' : '') + pad(Math.floor(n / 60) % 60) + ':' + pad(n % 60)
}

function MediaFacts({ row }) {
  const facts = [
    ['Torrent contents', row.pack && packDescription(row.pack)],
    ['Torrent name', row.pack?.name || row.folderName],
    ['Torrent size', row.pack?.bytes && size(row.pack.bytes)],
    ['Title match', row.release && row.release.confidence + ' · ' + row.release.reason],
    ['Release date', row.release?.date],
    [
      'Estimated bitrate',
      !row.bitrate &&
        row.estimatedBitrate &&
        (row.estimatedBitrate / 1e6).toLocaleString(undefined, { maximumFractionDigits: 3 }) +
          ' Mbps · file size and ' +
          row.estimateBasis,
    ],
    [
      'Video',
      [row.dimensions, row.bitDepth && row.bitDepth + '-bit', row.fps && row.fps + ' fps']
        .filter(Boolean)
        .join(' · '),
    ],
    [
      'File',
      [
        row.container,
        row.duration && runtime(row.duration),
        row.bitrate &&
          (row.bitrate / 1000000).toLocaleString(undefined, { maximumFractionDigits: 3 }) + ' Mbps',
      ]
        .filter(Boolean)
        .join(' · '),
    ],
    ['Audio tags', [row.audioFormats, row.channels].filter(Boolean).join(' · ')],
    ['Release group', row.group],
    ['Torrent file index', row.fileIdx != null && String(row.fileIdx)],
    ['Language hints', row.languageHints],
    ['Media info', row.infoSource],
  ].filter(([, v]) => v)
  return (
    facts.length > 0 && (
      <dl className="media-facts">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    )
  )
}

function FileInfo({ row, star, preview }) {
  const trackList = (items) =>
    items.map((t, i) => (
      <span className="track" key={i}>
        {[
          lang(t.lang),
          t.codec,
          t.channels && t.channels + ' ch',
          t.sampleRate && t.sampleRate / 1000 + ' kHz',
          t.bitrate && Math.round(t.bitrate / 1000) + ' kbps',
          t.forced && 'Forced',
          t.default && 'Default',
          t.sdh && 'SDH',
          t.commentary && 'Commentary',
          t.title,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    ))
  return (
    <div className="file-info">
      <h3 className="break">{row.file}</h3>
      <p>
        {[
          row.source,
          row.indexer !== row.source && row.indexer,
          size(row.bytes),
          row.resolution && quality(row.resolution),
          row.codec,
          row.format,
          row.hdr,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <MediaFacts row={row} />
      <p>
        Source · {row.source}
        {row.indexer && row.indexer !== row.source ? ' / ' + row.indexer : ''} ·{' '}
        {row.evidence === 'inspected'
          ? 'Tracks measured locally'
          : row.evidence === 'reported'
            ? 'Reported tracks'
            : 'Unknown tracks'}
      </p>
      {star}
      {(row.addable || row.hash || row.hasFiles || row.cachedRD != null) && (
        <TorrentPreview row={row} {...preview} />
      )}
      <h4>Embedded subtitles</h4>
      <div className="chips">
        {trackList(row.subs)}
        {!row.subs.length && (row.evidence === 'inspected' ? 'None found' : 'Unknown')}
      </div>
      {row.externalSubs?.length > 0 && <p>External subtitles · {row.externalSubs.map(lang).join(', ')}</p>}
      <h4>Audio</h4>
      <div className="chips">
        {trackList(row.audio)}
        {!row.audio.length && (row.evidence === 'inspected' ? 'None found' : 'Unknown')}
      </div>
      <p>
        {row.savedInspection
          ? 'Saved MediaInfo inspection · ' + new Date(row.savedInspection).toLocaleString()
          : row.evidence === 'inspected'
            ? 'Inspected with MediaInfo.'
            : row.evidence === 'reported'
              ? 'Reported by the source. Inspect to check the file.'
              : 'Track metadata is incomplete.'}
      </p>
      {row.detail && row.detail !== row.file && (
        <details>
          <summary>Source description</summary>
          <p className="break">{row.detail}</p>
        </details>
      )}
      {row.seeders != null && <p>{row.seeders} seeders</p>}
      {row.pack && (
        <p>
          Check the individual files before starting a transfer. A pack can include extras or only part of a
          collection.
        </p>
      )}
    </div>
  )
}

function DebridOptions({ row, close, add, working }) {
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  async function save() {
    if (
      !confirm(
        'Send the full link from ' +
          row.linkHost +
          ' to Real-Debrid? It may contain private access tokens. This can add a download history entry and use traffic.',
      )
    )
      return
    setSaving(true)
    setError('')
    try {
      await api('save-link', { id: row.id, confirm: true })
      setSaved(true)
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal title="Add to Real-Debrid" close={close} locked={working || saving}>
      <h3 className="break">{row.file}</h3>
      <p>
        The source did not provide a torrent. Paste its magnet link or info hash to add a transfer and choose
        the files.
      </p>
      <form
        className="line wrap"
        onSubmit={(e) => {
          e.preventDefault()
          const value = e.currentTarget.elements.magnet.value.trim()
          if (value) add(value)
        }}
      >
        <input
          required
          name="magnet"
          aria-label="Magnet link or info hash"
          placeholder="Magnet link or info hash"
          autoComplete="off"
          disabled={saving || working}
        />
        <button className="primary" disabled={saving || working}>
          Add torrent
        </button>
      </form>
      {row.linkHost &&
        (saved ? (
          <p className="good" role="status">
            Saved to Real-Debrid downloads.
          </p>
        ) : (
          <>
            <p>
              For a supported host, save just the link from {row.linkHost} to your RD downloads. This does not
              create a torrent transfer.
            </p>
            <button onClick={save} disabled={saving || working}>
              {saving && <Spin />}Save link to RD downloads
            </button>
          </>
        ))}
      <ErrorNote message={error} />
    </Modal>
  )
}

export function Details({
  row,
  close,
  act,
  setup,
  connected,
  working,
  star,
  desktop,
  preview,
  inspecting,
  folder,
}) {
  const [options, showOptions] = useState(false)
  const selection = useState({ picked: [] })
  const [{ picked, listing }] = selection
  function add() {
    if (!connected) return setup()
    if (row.addable) return act('add', row)
    showOptions(true)
  }
  return (
    <>
      <Modal
        title={folder ? 'Torrent folder' : 'File details'}
        close={close}
        locked={preview?.status.testing}
      >
        {folder ? (
          <div className="file-info">
            <h3 className="break">{row.pack?.name || row.folderName || 'Folder containing ' + row.file}</h3>
            <TorrentPreview row={row} {...preview} selection={selection} folder />
          </div>
        ) : (
          <FileInfo row={row} star={star} preview={{ ...preview, selection }} />
        )}
        {preview?.status.testing ? (
          <p>Keep ReelFiles open while the temporary transfer is checked and removed.</p>
        ) : picked.length ? (
          <fieldset
            className="line wrap file-actions"
            disabled={!!working}
            aria-label="Selected file actions"
          >
            <FolderActions
              files={picked}
              listing={listing}
              row={row}
              act={act}
              setup={setup}
              status={preview.status}
              open={preview.open}
            />
          </fieldset>
        ) : (
          <fieldset className="line wrap file-actions" disabled={!!working} aria-label="File actions">
            {working ? (
              <p role="status">
                <Spin /> {working === row.id ? 'Working…' : 'Another file action is in progress…'}
              </p>
            ) : (
              !folder &&
              row.playable && (
                <p>Inspection reads up to 16 MiB. Opening a link can start a provider transfer.</p>
              )
            )}

            {!folder && row.playable && (
              <>
                <button className="primary" onClick={() => act('watch', row)}>
                  <Play />
                  Watch
                </button>
                {desktop && (
                  <>
                    <button onClick={() => act('vlc', row)}>
                      <ExternalLink />
                      VLC
                    </button>
                    <button onClick={() => act('mpv', row)}>
                      <ExternalLink />
                      mpv
                    </button>
                  </>
                )}
                <DownloadButton rows={[row]} />
                <button disabled={!!inspecting} onClick={() => act('inspect', row)}>
                  <ScanLine />
                  {row.savedInspection ? 'Reinspect tracks' : 'Inspect tracks'}
                </button>
              </>
            )}
            {!folder && (
              <CastButton
                onClick={castAction({
                  row,
                  files: [{ file: row.file, bytes: row.exactBytes }],
                  act,
                  status: preview?.status,
                  open: preview?.open,
                })}
              />
            )}
            {folder && row.match && (
              <button onClick={() => preview.open(row.match.id)}>
                <FolderOpen />
                View transfer
              </button>
            )}
            {act && !row.transferId && !row.match && (
              <button disabled={connected && !!row.hash && preview.status.checking} onClick={add}>
                <CloudDownload />
                {connected ? 'Add to Real-Debrid' : 'Connect Real-Debrid'}
              </button>
            )}
            {!row.playable && !row.addable && (
              <p>
                {row.protocol === 'usenet'
                  ? 'Real-Debrid needs a torrent instead of a Usenet release.'
                  : 'No direct stream or usable torrent was supplied for this file.'}
              </p>
            )}
          </fieldset>
        )}
      </Modal>
      {options && (
        <DebridOptions
          row={row}
          working={!!working}
          close={() => showOptions(false)}
          add={(magnet) => act('add', row, { magnet })}
        />
      )}
    </>
  )
}
