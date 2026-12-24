import React, { useState, useEffect } from 'react'
import {
  Bookmark,
  Trash2,
  ExternalLink,
  Check,
  Play,
  Cast,
  ScanLine,
  CloudDownload,
  Download,
  ChevronRight,
  RefreshCw,
  FolderOpen,
  ArrowLeft,
  ArrowRight,
} from 'lucide-react'
import { DownloadButton, useDownload } from './Downloads.jsx'
import { Bulk, useSelection } from './Bulk.jsx'
import { HashButtons, TorrentPreview } from './Availability.jsx'
import { isVideo } from '../src/fileInfo.js'
import { packDescription, resolveFolderFiles } from './packs.js'
import { api, ErrorNote, Spin, Modal, size, lang, quality } from './common.jsx'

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

function FileActions({ files, run }) {
  return (
    <>
      {files.length === 1 && isVideo(files[0].file) && (
        <>
          <button onClick={() => run('watch')}>
            <Play />
            Watch
          </button>
          <button onClick={() => run('cast')}>
            <Cast />
            Cast
          </button>
        </>
      )}
      <button onClick={() => run('download')}>
        <Download />
        {files.length === 1 ? 'Download' : 'Download ZIP (' + files.length + ')'}
      </button>
    </>
  )
}

function confirmSelection(files, action, existing = false) {
  const names = files
    .slice(0, 5)
    .map((f) => f.file)
    .join('\n')
  const more = files.length > 5 ? '\n… and ' + (files.length - 5) + ' more' : ''
  const next = {
    watch: ' Play the video when ready.',
    cast: ' Open the cast picker when ready.',
    download: ' Start the download when ready.',
    add: '',
  }[action]
  const prompt = existing
    ? 'Start this Real-Debrid transfer for only '
    : 'Add this torrent to Real-Debrid and start a transfer for only '
  return confirm(
    prompt +
      files.length +
      (files.length === 1 ? ' selected file?' : ' selected files?') +
      next +
      '\n\n' +
      names +
      more,
  )
}

function FolderActions({ row, files, listing, status, act, setup, open }) {
  const download = useDownload()
  const candidates = status.results.filter(
    (r) => r.playable && (r.id === row.id || (row.hash && r.hash === row.hash)),
  )
  const ready = resolveFolderFiles(
    files,
    candidates.map((r) => ({ ...r, bytes: r.exactBytes })),
    listing,
  )
  const canAdd = row.addable && row.hash && !row.match && status.connected
  function run(action) {
    if (action !== 'add' && ready) {
      if (action === 'download') return download(ready, ready.length > 1)
      const file = ready[0]
      return act(action, file.id === row.id ? row : { ...file, video: '' })
    }
    if (confirmSelection(files, action))
      act('add', row, undefined, { request: { action, files, listing, hash: row.hash } })
  }
  return (
    <>
      {!ready && canAdd && <p>These files need a Real-Debrid transfer first. You’ll be asked to confirm.</p>}
      {canAdd && (
        <button className="primary" disabled={status.checking} onClick={() => run('add')}>
          <CloudDownload />
          Add to Real-Debrid ({files.length})
        </button>
      )}
      {row.match && (
        <button onClick={() => open(row.match.id)}>
          <FolderOpen />
          View transfer
        </button>
      )}
      {!status.connected && row.addable && <button onClick={setup}>Connect Real-Debrid</button>}
      {!ready && (!row.addable || !row.hash) && (
        <p>A torrent hash or matching playable link is needed. Clear the selection to see other options.</p>
      )}
      {(ready || (canAdd && !status.checking)) && <FileActions files={files} run={run} />}
    </>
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
                <button onClick={() => act('cast', row)}>
                  <Cast />
                  Cast
                </button>
                <DownloadButton rows={[row]} />
                <button disabled={!!inspecting} onClick={() => act('inspect', row)}>
                  <ScanLine />
                  {row.savedInspection ? 'Reinspect tracks' : 'Inspect tracks'}
                </button>
              </>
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
          add={(magnet) => act('add', row, undefined, { magnet })}
        />
      )}
    </>
  )
}

export function Library({ connected, active, scroll, setup, open, revision, savedList }) {
  const [page, setPage] = useState(1),
    [rows, setRows] = useState([]),
    [error, setError] = useState(''),
    [busy, wait] = useState(false)
  const [sort, order] = useState('recent')
  const [search, filter] = useState(''),
    [refresh, reload] = useState(0)
  const restoreScroll = React.useRef(true)
  React.useLayoutEffect(() => {
    if (!active) restoreScroll.current = true
    else if (restoreScroll.current && !busy && rows.length) {
      restoreScroll.current = false
      window.scrollTo(0, scroll)
    }
  }, [active, busy, rows, scroll])
  useEffect(() => {
    setRows([])
    if (!connected || !active) return
    let cancelled = false
    wait(true)
    setError('')
    api('library', { all: true })
      .then((data) => {
        if (!cancelled) setRows(data)
      })
      .catch((e) => {
        if (!cancelled) setError(e.message)
      })
      .finally(() => {
        if (!cancelled) wait(false)
      })
    return () => {
      cancelled = true
    }
  }, [connected, active, refresh, revision])
  const matches = rows.filter((t) =>
    [t.name, t.status.replaceAll('_', ' '), t.hash]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  )
  if (sort !== 'recent')
    matches.sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name, undefined, { numeric: true })
        : sort === 'status'
          ? a.status.localeCompare(b.status)
          : b[sort] - a[sort],
    )
  const pages = Math.max(1, Math.ceil(matches.length / 100))
  const current = Math.min(pages, page)
  return (
    <div className="page">
      <div className="between">
        <h1>Real-Debrid library</h1>
        {connected && (
          <button aria-label="Refresh library" onClick={() => reload(refresh + 1)}>
            <RefreshCw />
          </button>
        )}
      </div>
      <div className="wrap">
        <button onClick={savedList}>
          <Bookmark />
          Favorites &amp; history
        </button>
        {!connected && (
          <button className="primary" onClick={setup}>
            Connect Real-Debrid
          </button>
        )}
      </div>
      {connected && (
        <>
          <div className="line wrap">
            <input
              placeholder="Search all transfers…"
              value={search}
              onChange={(e) => {
                filter(e.target.value)
                setPage(1)
              }}
            />
            <select
              aria-label="Sort library"
              value={sort}
              onChange={(e) => {
                order(e.target.value)
                setPage(1)
              }}
            >
              <option value="recent">Library order</option>
              <option value="name">Name A–Z</option>
              <option value="bytes">Largest first</option>
              <option value="progress">Progress ↓</option>
              <option value="status">Status</option>
            </select>
          </div>
          {error && <button onClick={() => reload(refresh + 1)}>Retry library</button>}
          <ErrorNote message={error} />
          {busy ? (
            <Spin />
          ) : (
            matches.slice((current - 1) * 100, current * 100).map((t) => (
              <button key={t.id} className="entry" onClick={() => open(t.id)}>
                <FolderOpen />
                <div>
                  <b>{t.name}</b>
                  <small>
                    {size(t.bytes)} · {t.status.replaceAll('_', ' ')} · {t.progress}%
                  </small>
                </div>
                <ChevronRight />
              </button>
            ))
          )}
          {!busy && !matches.length && !error && (
            <p>{search ? 'No matching transfers.' : 'No transfers yet.'}</p>
          )}
          <div className="between pagination">
            <button disabled={busy || current === 1} onClick={() => setPage(current - 1)}>
              <ArrowLeft />
              Previous
            </button>
            <span>
              Page {current} of {pages} · {matches.length} transfers
            </span>
            <button disabled={busy || current >= pages} onClick={() => setPage(current + 1)}>
              Next
              <ArrowRight />
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export function Torrent({ id, target, request, act, working, close, detail, changed, measured, additional }) {
  const active = React.useRef(true)
  const download = useDownload()
  const [pending, setPending] = useState(request)
  const [polls, setPolls] = useState(0)
  function run(action, files) {
    if (action === 'download') download(files, files.length > 1)
    else act(action, files[0])
  }
  async function addSeparate(row) {
    if (
      !confirm(
        'Request a separate transfer for “' +
          row.file +
          '”? The existing transfer will be kept. Choose files before starting the new transfer.',
      )
    )
      return
    wait(true)
    setError('')
    try {
      const result = await api('additional', {
        id: row.id,
        confirm: true,
        source: target?.addable && target.hash === row.hash ? target.id : undefined,
      })
      if (active.current) additional(result.id, { ...row, transferId: result.id })
    } catch (e) {
      setError(e.message)
    } finally {
      wait(false)
    }
  }
  const [torrent, setTorrent] = useState(),
    [checked, choose] = useState([]),
    [error, setError] = useState(''),
    [busy, wait] = useState(false)
  const selection = useSelection(torrent?.files || [])
  async function remove() {
    if (
      !confirm(
        'Remove “' +
          torrent.name +
          '” from Real-Debrid? This deletes the entire transfer, including all selected files, and revokes its ReelFiles casts. This cannot be undone.',
      )
    )
      return
    wait(true)
    setError('')
    try {
      changed(await api('delete', { id, confirm: true }))
    } catch (e) {
      setError(e.message)
    } finally {
      wait(false)
    }
  }
  async function refresh(select = false, job = pending) {
    wait(true)
    setError('')
    try {
      if (select) {
        await api('select', { id, ids: checked })
        changed()
      }
      const read = () => api('torrent', { id, video: target?.video, hash: target?.hash })
      let next = await read()
      if (!active.current) return
      if (job) {
        const resolve = () =>
          next.id === id &&
          job.hash &&
          next.hash === job.hash &&
          resolveFolderFiles(job.files, next.files, job.listing)
        if (next.status === 'waiting_files_selection' && !job.submitted) {
          const matches = resolve()
          if (!matches) {
            setPending(null)
            setError(
              'Could not uniquely match all selected files. Nothing was selected. Review the transfer and select files manually.',
            )
          } else {
            await api('select', { id, hash: job.hash, entries: matches.map((f) => f.id), confirm: true })
            changed()
            if (!active.current) return
            setPending(job.action === 'add' ? null : { ...job, submitted: true })
            next = await read()
            if (!active.current) return
          }
        }
        if (next.status === 'downloaded') {
          setPending(null)
          const files = resolve()
          if (!files || files.some((f) => !f.selected)) {
            setError(
              'Could not uniquely match the selected files in the ready transfer. Review the files below.',
            )
          } else if (job.action !== 'add' && files.every((f) => f.playable)) {
            run(job.action, files)
          }
        } else if (
          ![
            'magnet_conversion',
            'waiting_files_selection',
            'queued',
            'downloading',
            'compressing',
            'uploading',
          ].includes(next.status)
        ) {
          setPending(null)
          setError('The transfer is not ready. Check its Real-Debrid status before trying again.')
        }
      }
      const basename = (path) => path.split(/[\\/]/).at(-1)
      if (target && !request) {
        const matches = next.files.filter(
          (f) =>
            (!target.hash || next.hash === target.hash) &&
            (target.fileId != null
              ? f.fileId === target.fileId && f.file === target.file
              : basename(f.file) === basename(target.file) &&
                (!target.exactBytes || !f.bytes || f.bytes === target.exactBytes)),
        )
        if (matches.length === 1) {
          const file = matches[0]
          next.match = file.id
          next.files = [file, ...next.files.filter((f) => f !== file)]
          if (!torrent && target.fileId != null && file.playable) detail(file)
        }
      }
      const available = new Set(next.files.map((f) => f.fileId))
      choose(checked.filter((n) => available.has(n)))
      setTorrent(next)
      selection.set([])
    } catch (e) {
      setPending(null)
      setError(e.message)
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    active.current = true
    refresh()
    return () => {
      active.current = false
    }
  }, [id])
  useEffect(() => {
    if (!pending || busy || !torrent || polls >= 10) return
    const timer = setTimeout(() => {
      setPolls((n) => n + 1)
      refresh()
    }, 3000)
    return () => clearTimeout(timer)
  }, [pending, busy, torrent, polls])
  const selecting = !pending && torrent?.status === 'waiting_files_selection'
  const videos = torrent?.files.filter((f) => isVideo(f.file)) || []
  const picked = new Set(checked)
  const chosen = torrent?.files.filter((f) => picked.has(f.fileId)) || []
  const bytes = chosen.reduce((sum, f) => sum + f.bytes, 0)
  function start(action) {
    if (!confirmSelection(chosen, action, true)) return
    const job = { action, files: chosen, listing: torrent.files, hash: torrent.hash }
    setPending(job)
    setPolls(0)
    refresh(false, job)
  }
  return (
    <Modal title="Real-Debrid files" close={close} locked={busy && (!!torrent || !!pending)}>
      <ErrorNote message={error} />
      {pending && (
        <p role="status" className="break">
          {busy && <Spin />} Waiting for Real-Debrid ·{' '}
          {pending.files.length === 1 ? pending.files[0].file : pending.files.length + ' files'}.
          {polls >= 10 ? ' Use Refresh to check again.' : ' Checking automatically.'} Closing stops this
          action and leaves the transfer in your library.
        </p>
      )}
      {torrent && (
        <>
          <h3 className="break">{torrent.name}</h3>
          <p>
            {torrent.status.replaceAll('_', ' ')} · {torrent.progress}%
          </p>
          <HashButtons hash={torrent.hash} />
          {target && !request && (
            <p>
              {torrent.match
                ? 'Matching file shown first.'
                : 'No unique filename match. Check the files in this torrent.'}
            </p>
          )}
          {torrent.status === 'downloaded' && torrent.files.some((f) => !f.selected) && (
            <p className="notice">
              Only selected files are available. You can request a separate transfer for a missing file
              without removing this one.
            </p>
          )}
          <Bulk
            selection={selection}
            selectLabel={
              selection.ready.length === torrent.files.length
                ? 'Select all files'
                : 'Select all available files'
            }
          />
          {selection.selected.length === 1 && (
            <fieldset className="line wrap file-actions" disabled={busy || !!working}>
              <FileActions files={selection.selected} run={(action) => run(action, selection.selected)} />
            </fieldset>
          )}
          {selecting && (
            <>
              <p>
                Choose the files to send to Real-Debrid. Review your selection before starting the transfer.
              </p>
              <div className="batch wrap">
                <button
                  className="text"
                  disabled={busy}
                  onClick={() => choose(torrent.files.map((f) => f.fileId))}
                >
                  Select all files
                </button>
                {!!videos.length && (
                  <button
                    className="text"
                    disabled={busy}
                    onClick={() => choose(videos.map((f) => f.fileId))}
                  >
                    Select videos
                  </button>
                )}
                <button className="text" disabled={busy || !checked.length} onClick={() => choose([])}>
                  Clear selection
                </button>
                <small>
                  {checked.length} of {torrent.files.length} selected{bytes > 0 && ' · ' + size(bytes)}
                </small>
                <button className="primary" disabled={!checked.length || busy} onClick={() => refresh(true)}>
                  <Check />
                  Start transfer ({checked.length})
                </button>
                {!!chosen.length && torrent.hash && !busy && <FileActions files={chosen} run={start} />}
              </div>
            </>
          )}
          {torrent.status === 'downloaded' && !torrent.files.some((f) => f.playable) && (
            <p>The provider did not return one link per selected file. Open this transfer in Real-Debrid.</p>
          )}
          {torrent.files.map((row) =>
            selecting ? (
              <label className="entry" key={row.id}>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={picked.has(row.fileId)}
                  onChange={(e) =>
                    choose(
                      e.target.checked ? [...checked, row.fileId] : checked.filter((i) => i !== row.fileId),
                    )
                  }
                />
                <div>
                  {row.file}
                  <small>
                    {size(row.bytes)}
                    {torrent.match === row.id && ' · Match'}
                  </small>
                </div>
              </label>
            ) : (
              <div className="entry pack-entry" key={row.id}>
                {selection.checkbox(row)}
                <button disabled={!row.playable || busy} onClick={() => detail(measured[row.id] || row)}>
                  <div>
                    {row.file}
                    <small>
                      {size(row.bytes)}
                      {torrent.match === row.id && ' · Match'}
                      {!row.selected ? ' · Not selected' : ''}
                    </small>
                  </div>
                  {row.playable && <ChevronRight />}
                </button>
                {!row.selected && row.hash && torrent.status === 'downloaded' && (
                  <button className="text extra-transfer" disabled={busy} onClick={() => addSeparate(row)}>
                    Add separately
                  </button>
                )}
              </div>
            ),
          )}
        </>
      )}
      <div className="line wrap">
        <button onClick={() => refresh()} disabled={busy}>
          {busy ? <Spin /> : <RefreshCw />}Refresh
        </button>
        {torrent && !pending && (
          <button className="danger" disabled={busy} onClick={remove}>
            <Trash2 />
            Delete transfer
          </button>
        )}
      </div>
    </Modal>
  )
}
