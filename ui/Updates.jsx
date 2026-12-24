import React, { useEffect, useState } from 'react'
import { ArrowDownToLine } from 'lucide-react'
import { Modal, ErrorNote, Spin, size } from './common.jsx'

const updates = window.reelUpdates
const startupKey = 'reelfiles.checkUpdates'

export function Updates() {
  const [open, setOpen] = useState(false)
  const [info, setInfo] = useState({})
  const [busy, setBusy] = useState('')
  const [automatic, setAutomatic] = useState(() => {
    try {
      return localStorage.getItem(startupKey) !== 'off'
    } catch {
      return true
    }
  })

  async function run(action) {
    setBusy(action)
    try {
      const result = await updates[action]()
      setInfo(result)
      if (action === 'status' && result.supported && automatic) await run('check')
    } catch {
      setInfo((previous) => ({
        ...previous,
        error: 'Could not reach the desktop updater. Reopen ReelFiles and try again.',
      }))
    } finally {
      setBusy('')
    }
  }

  useEffect(() => {
    run('status')
  }, [])

  function changeStartup(enabled) {
    try {
      localStorage.setItem(startupKey, enabled ? 'on' : 'off')
      setAutomatic(enabled)
    } catch {
      setInfo((previous) => ({ ...previous, error: 'Could not save your update preference.' }))
    }
  }

  const title = info.available ? 'Update available · ReelFiles ' + info.available : 'App updates'
  return (
    <>
      <button
        className={'icon' + (info.available ? ' update-ready' : '')}
        title={title}
        aria-label={title}
        onClick={() => setOpen(true)}
      >
        <ArrowDownToLine />
      </button>
      {open && (
        <Modal title="App updates" close={() => setOpen(false)} locked={busy === 'install'}>
          {info.installed && <p>Installed version · ReelFiles {info.installed}</p>}
          {info.supported === false && (
            <p>Updates are available in the packaged Apple silicon and portable Windows x64 apps.</p>
          )}
          {info.supported && (
            <label className="check">
              <input type="checkbox" checked={automatic} onChange={(e) => changeStartup(e.target.checked)} />
              Check for updates on startup
            </label>
          )}
          <ErrorNote message={info.error} />
          {busy && (
            <p className="hint" role="status">
              <Spin />
              {busy === 'install' ? 'Preparing the update…' : 'Checking for updates…'}
            </p>
          )}
          {!busy && info.status === 'current' && <p role="status">ReelFiles is up to date.</p>}
          {!busy && info.status === 'unreleased' && (
            <p role="status">There are no published stable releases yet.</p>
          )}
          {info.available && (
            <div className="card">
              <h3>
                ReelFiles {info.available} · {size(info.size)}
              </h3>
              <p>Finish any downloads or playback before restarting.</p>
              <div className="wrap">
                <button disabled={!!busy} className="primary" onClick={() => run('install')}>
                  <ArrowDownToLine />
                  Install and restart
                </button>
                <button disabled={!!busy} onClick={() => run('dismiss')}>
                  Dismiss update
                </button>
              </div>
            </div>
          )}
          {info.supported && (
            <button disabled={!!busy} onClick={() => run('check')}>
              Check for updates
            </button>
          )}
          {info.legacyToken && (
            <div className="card">
              <p>ReelFiles no longer uses the GitHub token saved by an earlier version.</p>
              <button disabled={!!busy} onClick={() => run('forget')}>
                Remove saved token
              </button>
            </div>
          )}
        </Modal>
      )}
    </>
  )
}
