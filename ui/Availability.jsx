import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Cloud, RefreshCw, FolderOpen } from 'lucide-react'
import { enrichResults } from './results.js'
import { matchFiles } from './matching.js'
import { contents, withFileInfo } from '../src/fileInfo.js'
import { api, ErrorNote, Spin, CopyButton, size } from './common.jsx'

export function useAvailability(state, version, rows, pending, title) {
  const [library, setLibrary] = useState({})
  const [cache, setCache] = useState({})
  const [observations, record] = useState({})
  const [automatic, setAutomatic] = useState(false)
  const [testing, test] = useState(false)
  const [checking, wait] = useState(false)
  const [error, setError] = useState('')
  const serial = useRef(0)
  const hasHashes = rows.some((r) => r.hash)
  const connected = state?.connected
  const checker = state?.checker
  useEffect(() => {
    if (!connected) record({})
  }, [connected])
  useEffect(() => {
    const next = Math.min(...Object.values(observations).map((x) => x.checkedAt)) + 10 * 60 * 1000
    if (!Number.isFinite(next)) return
    const id = setTimeout(
      () =>
        record((prev) =>
          Object.fromEntries(
            Object.entries(prev).filter(([, x]) => Date.now() - x.checkedAt < 10 * 60 * 1000),
          ),
        ),
      Math.max(1, next - Date.now()),
    )
    return () => clearTimeout(id)
  }, [observations])
  async function liveTest(row) {
    if (
      testing ||
      checking ||
      !confirm(
        'Live test for “' +
          row.file.slice(0, 120) +
          '” on Real-Debrid?\n\nReelFiles will add this one torrent, select all its files if required, check its status, then remove the temporary transfer. This can start a download of the entire pack and trigger rate limits. If interrupted, the transfer may remain. Keep ReelFiles open.',
      )
    )
      return
    test(true)
    setError('')
    record((prev) => {
      const next = { ...prev }
      delete next[row.hash]
      return next
    })
    try {
      const result = await api('live-test', { id: row.id, hash: row.hash, confirm: true })
      if (result.existing) setLibrary((prev) => ({ ...prev, [row.hash]: result.existing }))
      else record((prev) => ({ ...prev, [row.hash]: result }))
    } catch (e) {
      setError(e.message)
    } finally {
      test(false)
    }
  }
  async function check(refresh = true, remote = false, single) {
    const n = ++serial.current
    wait(true)
    setError('')
    const failures = []
    try {
      if (connected) {
        const matches = await api('matches', { refresh })
        if (serial.current === n) setLibrary(matches)
      }
    } catch (e) {
      if (serial.current === n) setLibrary({})
      failures.push('Library lookup failed. ' + e.message)
    }
    if (remote && serial.current === n) {
      setCache((prev) => (single ? { ...prev, [single.hash]: undefined } : {}))
      const ids = single
        ? [single.id]
        : [...new Map(rows.filter((r) => r.hash).map((r) => [r.hash, r.id])).values()]
      try {
        for (let i = 0; i < ids.length; i += 100) {
          const result = await api('cache', { ids: ids.slice(i, i + 100) })
          if (serial.current !== n) return
          setCache((prev) => ({ ...prev, ...result }))
        }
      } catch (e) {
        failures.push('StremThru check failed. ' + e.message)
      }
    }
    if (serial.current === n) {
      setError(failures.join(' '))
      wait(false)
    }
  }
  useEffect(() => {
    setLibrary({})
    setCache({})
    setError('')
    wait(false)
    if (!checker) setAutomatic(false)
  }, [connected, checker, version, hasHashes])
  const lookup = checker && automatic && !pending && hasHashes
  useEffect(() => {
    if (hasHashes && (connected || lookup)) check(false, lookup)
    else wait(false)
    return () => {
      serial.current++
    }
  }, [connected, checker, version, hasHashes, lookup])
  const enriched = useMemo(
    () =>
      enrichResults(
        rows.map((row) => {
          const files = (checker && cache[row.hash]?.files) || (connected && observations[row.hash]?.files)
          if (!files?.length) return row
          const listed = row.contents?.count >= files.length ? row.contents : contents(files)
          return { ...withFileInfo(row, files), contents: listed }
        }),
        title,
      ),
    [rows, checker, cache, connected, observations, title],
  )
  const matched = useMemo(() => matchFiles(enriched, title), [enriched, title])
  function annotate(row) {
    if (row.transferId) return row
    const match = connected && library[row.hash]
    const report = checker && cache[row.hash]
    const live = connected && observations[row.hash]
    const cached = live ? (live.ready ? true : null) : (report?.cached ?? row.rdCached)
    const label = match
      ? 'Torrent in library · ' + match.status.replaceAll('_', ' ')
      : live
        ? live.ready
          ? 'RD ready · Live test'
          : 'RD unknown · Live test'
        : cached === true
          ? 'RD cached'
          : cached === false
            ? 'RD uncached'
            : 'RD unknown'
    return { ...row, match, cachedRD: cached, rdLabel: label, report, live }
  }
  return {
    connected,
    checker,
    automatic,
    setAutomatic,
    hasHashes,
    checking,
    error,
    check,
    results: matched.map(annotate),
    testing,
    liveTest,
  }
}

export function AvailabilityBar({ status, rows }) {
  if (!status.hasHashes || (!status.connected && !status.checker)) return null
  return (
    <>
      <div className="batch between wrap">
        <span>
          {status.checking ? <Spin /> : <Cloud />}{' '}
          {status.connected &&
            !status.checking &&
            !status.error &&
            rows.filter((r) => r.match).length + ' in library · '}
          {rows.filter((r) => r.cachedRD === true).length} reported cached
        </span>
        {status.connected && (
          <button className="text" disabled={status.checking} onClick={() => status.check()}>
            <RefreshCw />
            Refresh library matches
          </button>
        )}
        {status.checker && (
          <label className="check">
            <input
              type="checkbox"
              checked={status.automatic}
              onChange={(e) => {
                if (
                  !e.target.checked ||
                  confirm(
                    'Send all torrent hashes to your connected StremThru server for this search and future searches during this session? This includes filtered files and may include private indexer results.',
                  )
                )
                  status.setAutomatic(e.target.checked)
              }}
            />
            Auto-check via StremThru
          </label>
        )}
        {status.checker && (
          <button
            className="text"
            disabled={status.checking}
            onClick={() => {
              if (
                confirm(
                  'Send the torrent hashes from all results to your StremThru server to check Real-Debrid availability? This can include private indexer results.',
                )
              )
                status.check(true, true)
            }}
          >
            Check all via StremThru
          </button>
        )}
      </div>
      <ErrorNote message={status.error} />
    </>
  )
}

export function HashButtons({ hash }) {
  return (
    hash && (
      <div className="line wrap">
        <CopyButton text={'magnet:?xt=urn:btih:' + hash} label="Copy magnet" />
        <CopyButton text={hash} label="Copy hash" />
      </div>
    )
  )
}

export function TorrentPreview({ row, replace, open, status, folder = false, selection }) {
  const [files, show] = useState(null)
  const [busy, wait] = useState(false)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')
  const reported = row.report?.files?.length ? row.report.files : row.live?.files
  const provided =
    reported?.length && (!row.hasFiles || reported.length >= row.contents?.count) ? reported : null
  const listingId = row.pack?.listingId
  useEffect(() => {
    if (!folder) return
    if (provided) {
      show(provided)
      return
    }
    if (!listingId) return
    let active = true
    wait(true)
    api('folder', { id: listingId })
      .then((list) => {
        if (active) show(list)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
      .finally(() => {
        if (active) wait(false)
      })
    return () => {
      active = false
    }
  }, [folder, listingId, provided])
  async function preview() {
    const external = !provided && !row.hasFiles && !row.canGrab
    if (
      external &&
      !confirm(
        'Look up this hash on iTorrents.net? This shares the hash with a public metadata service. Skip this for private torrents.',
      )
    )
      return
    setError('')
    wait(true)
    try {
      if (provided) show(provided)
      else {
        const result = await api('preview', { id: row.id, public: external })
        replace(result.row)
        show(result.files)
      }
    } catch (e) {
      setError(e.message)
    } finally {
      wait(false)
    }
  }
  const visible = files?.filter((f) => f.file.toLowerCase().includes(filter.toLowerCase()))
  const [{ picked }, setSelection] = selection
  const choose = (picked) => setSelection({ picked, listing: files })
  const checked = new Set(picked)
  const hidden = picked.length - (visible?.filter((f) => checked.has(f)).length || 0)
  useEffect(() => {
    setSelection({ picked: [] })
  }, [files, setSelection])
  return (
    <section className="torrent-preview">
      {!folder && !row.transferId && (
        <>
          {row.match && (
            <button className="text" onClick={() => open(row.match.id)}>
              <FolderOpen />
              {row.rdLabel} · View transfer
            </button>
          )}
          <p>
            {row.live ? (
              <>
                {row.live.ready
                  ? 'Ready immediately on Real-Debrid.'
                  : 'Real-Debrid reported ' + row.live.status.replaceAll('_', ' ') + '. Cache unknown.'}{' '}
                Tested at {new Date(row.live.checkedAt).toLocaleTimeString()}. Temporary transfer
                removed.{' '}
              </>
            ) : row.cachedRD == null ? (
              'Real-Debrid cache unknown.'
            ) : (
              (row.report?.cached ? 'StremThru' : row.rdVia || 'Source') +
              ' reports ' +
              (row.cachedRD ? 'cached' : 'uncached') +
              ' on Real-Debrid.'
            )}{' '}
            {row.match
              ? 'The torrent hash matches. Check which files were selected.'
              : status.checking
                ? 'Checking your library…'
                : row.live
                  ? 'Results expire after 10 minutes.'
                  : 'Cache reports can change.'}
          </p>
          <div className="wrap">
            {status.connected && row.addable && row.hash && !row.match && (
              <button
                disabled={busy || status.checking || status.testing}
                onClick={() => status.liveTest(row)}
              >
                {status.testing ? (
                  <>
                    <Spin />
                    Testing and cleaning up…
                  </>
                ) : (
                  'Live test on Real-Debrid'
                )}
              </button>
            )}
            {status.checker && row.hash && (
              <button
                className="text"
                disabled={status.checking || status.testing}
                onClick={() => {
                  if (
                    confirm(
                      'Send just this torrent hash to your StremThru server to check Real-Debrid availability?',
                    )
                  )
                    status.check(false, true, row)
                }}
              >
                Check via StremThru
              </button>
            )}
          </div>
          <ErrorNote message={status.error} />
        </>
      )}
      {!folder && <HashButtons hash={row.hash} />}
      {folder && !files?.length && !busy && !error && !listingId && (
        <p>
          {row.canGrab || row.hash
            ? 'The source did not include a file list.'
            : 'The source supplied no file list or torrent link. You can add a magnet or hash to see the files in Real-Debrid.'}
        </p>
      )}
      {folder && busy && <Spin />}
      {!row.transferId && (row.hash || row.canGrab || row.hasFiles) && !files?.length && (
        <>
          {files && <p>The indexer returned a magnet without a file list.</p>}
          <button disabled={busy || status.testing} onClick={preview}>
            {busy ? <Spin /> : <FolderOpen />}
            {provided || row.hasFiles
              ? 'Show torrent contents'
              : row.canGrab
                ? 'Get torrent details from Prowlarr'
                : 'Preview via iTorrents'}
          </button>
          {row.canGrab && !row.hasFiles && <small>Prowlarr may count this as a grab.</small>}
        </>
      )}
      <ErrorNote message={error} />
      {!!files?.length && (
        <>
          <h4>
            {files.length} files · {size(contents(files).bytes || row.pack?.bytes)}
          </h4>
          <input
            placeholder="Filter torrent contents…"
            aria-label="Filter torrent contents"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <div className="folder-selection wrap">
            <button
              type="button"
              className="text"
              disabled={picked.length === files.length}
              onClick={() => choose(files)}
            >
              Select all
            </button>
            {visible.length < files.length && (
              <button
                type="button"
                className="text"
                disabled={visible.every((f) => checked.has(f))}
                onClick={() => choose([...new Set([...picked, ...visible])])}
              >
                Select visible
              </button>
            )}
            <button type="button" className="text" disabled={!picked.length} onClick={() => choose([])}>
              Clear selection
            </button>
            <span aria-live="polite">
              {picked.length} selected{hidden > 0 && ' · ' + hidden + ' hidden'}
            </span>
          </div>
          <div className="pack-files">
            {!visible.length && <p>No files match this filter.</p>}
            {visible.map((f, i) => (
              <div key={i}>
                <label className="between folder-item">
                  <input
                    type="checkbox"
                    aria-label={'Select ' + f.file}
                    checked={checked.has(f)}
                    onChange={(e) =>
                      choose(e.target.checked ? [...picked, f] : picked.filter((other) => other !== f))
                    }
                  />
                  <span className="break">
                    <span>{f.file}</span>
                    {f.media && (
                      <small>
                        {[
                          f.media.dimensions,
                          f.media.codec,
                          f.media.hdr,
                          f.media.audio?.length &&
                            'Audio ' + f.media.audio.map((t) => t.lang || t.codec || '?').join(', '),
                          f.media.subs?.length && 'Subs ' + f.media.subs.map((t) => t.lang || '?').join(', '),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    )}
                  </span>
                  <small>{f.estimatedBytes ? '≈' + size(f.estimatedBytes) : size(f.bytes)}</small>
                </label>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
