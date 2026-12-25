import React from 'react'
import { Play, Cast, CloudDownload, Download, FolderOpen } from 'lucide-react'
import { useDownload } from './Downloads.jsx'
import { isVideo } from '../src/fileInfo.js'
import { resolveFolderFiles } from './packs.js'

export function castAction({ row, files, listing, status, act, open }) {
  if (!row.hash || files.length !== 1 || !isVideo(files[0].file)) return
  if (row.transferId && row.fileId != null && row.playable) return () => act('cast', row)
  if (!status?.connected || status.checking) return
  const request = { action: 'cast', files, listing, hash: row.hash }
  if (row.match?.status === 'downloaded') return () => open(row.match.id, { ...request, submitted: true })
  if (row.addable && !row.match)
    return () => {
      if (confirmSelection(files, 'cast')) act('add', row, { request })
    }
}

export function CastButton({ onClick }) {
  return (
    onClick && (
      <button onClick={onClick}>
        <Cast /> Cast
      </button>
    )
  )
}

export function FileActions({ files, run, canCast }) {
  return (
    <>
      {files.length === 1 && isVideo(files[0].file) && (
        <>
          <button onClick={() => run('watch')}>
            <Play />
            Watch
          </button>
          {canCast && <CastButton onClick={() => run('cast')} />}
        </>
      )}
      <button onClick={() => run('download')}>
        <Download />
        {files.length === 1 ? 'Download' : 'Download ZIP (' + files.length + ')'}
      </button>
    </>
  )
}

export function confirmSelection(files, action, existing = false) {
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

export function FolderActions({ row, files, listing, status, act, setup, open }) {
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
  const cast = castAction({ row, files, listing, status, act, open })
  function run(action) {
    if (action !== 'add' && ready) {
      if (action === 'download') return download(ready, ready.length > 1)
      const file = ready[0]
      return act(action, file.id === row.id ? row : { ...file, video: '' })
    }
    if (confirmSelection(files, action))
      act('add', row, { request: { action, files, listing, hash: row.hash } })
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
      <CastButton onClick={cast} />
      {(ready || (canAdd && !status.checking)) && <FileActions files={files} run={run} />}
    </>
  )
}
