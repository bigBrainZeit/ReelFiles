import React, { useState, useEffect } from 'react'
import { Trash2, Check, ChevronRight, RefreshCw } from 'lucide-react'
import { useDownload } from './Downloads.jsx'
import { Bulk, useSelection } from './Bulk.jsx'
import { HashButtons } from './Availability.jsx'
import { isVideo } from '../src/fileInfo.js'
import { resolveFolderFiles } from './packs.js'
import { api, ErrorNote, Spin, Modal, size } from './common.jsx'
import { FileActions, confirmSelection } from './FolderActions.jsx'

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
          '” from Real-Debrid? This deletes the entire transfer, including all selected files. DMM casts are managed separately. This cannot be undone.',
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
          } else if (job.action !== 'add') {
            if (files.every((f) => f.playable)) run(job.action, files)
            else setError('Real-Debrid did not provide links for these files. Refresh the transfer.')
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
              <FileActions
                canCast={!!torrent.hash}
                files={selection.selected}
                run={(action) => run(action, selection.selected)}
              />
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
                {!!chosen.length && torrent.hash && !busy && (
                  <FileActions canCast files={chosen} run={start} />
                )}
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
