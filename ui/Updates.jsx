import React, { useEffect, useState } from 'react'
import { ArrowDownToLine } from 'lucide-react'
import { Modal, ErrorNote, Spin, size } from './common.jsx'

const updates = window.reelUpdates

export function Updates() {
  const [open, setOpen] = useState(false)
  const [info, setInfo] = useState({})
  const [busy, setBusy] = useState('')

  async function run(action, ...args) {
    setBusy(action)
    try {
      const result = await updates[action](...args)
      setInfo(result)
      if (action === 'status' && result.saved && result.supported) await run('check')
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

  function check(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    event.currentTarget.reset()
    run('check', form.get('token'), form.has('remember'))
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
              <button disabled={!!busy} className="primary" onClick={() => run('install')}>
                <ArrowDownToLine />
                Install and restart
              </button>
            </div>
          )}
          {info.supported && !info.saved && !info.available && (
            <form className="card" onSubmit={check}>
              <p>
                To check private releases, use a fine-grained GitHub token limited to bigBrainZeit/ReelFiles
                with read-only Contents access.
              </p>
              <input
                aria-label="GitHub token"
                name="token"
                type="password"
                autoComplete="off"
                placeholder="GitHub token"
                required
                disabled={!!busy}
              />
              <label className="check">
                <input name="remember" type="checkbox" disabled={!!busy} />
                Remember with OS encryption and check on startup
              </label>
              <button className="primary" disabled={!!busy}>
                Check for updates
              </button>
            </form>
          )}
          {info.saved && (
            <p>ReelFiles checks private releases at startup using your encrypted GitHub token.</p>
          )}
          {(info.saved || info.available) && (
            <div className="wrap">
              {info.saved && (
                <button disabled={!!busy} onClick={() => run('check')}>
                  Check for updates
                </button>
              )}
              <button disabled={!!busy} onClick={() => run('forget')}>
                {info.saved ? 'Forget token' : 'Dismiss update'}
              </button>
            </div>
          )}
        </Modal>
      )}
    </>
  )
}
