import React, { useState } from 'react'
import { Trash2, ArrowRight } from 'lucide-react'
import { api, ErrorNote, Spin, Modal } from './common.jsx'
import { MetadataSettings } from './MetadataSettings.jsx'
import { QuickAdd } from './QuickAdd.jsx'
import { Casts } from './Casts.jsx'
import { AccountSettings } from './AccountSettings.jsx'
import { SourceSettings } from './SourceSettings.jsx'

function SavedInspections() {
  const [stats, show] = useState()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  async function load(clear = false) {
    if (
      clear &&
      !confirm(
        'Clear all saved inspections on this device? Current results stay visible. A new search may inspect playable files again if auto-inspect is on.',
      )
    )
      return
    wait(true)
    fail('')
    try {
      show(await api('inspections', { clear }))
    } catch (e) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <details
      className="card checker"
      onToggle={(e) => {
        if (e.currentTarget.open) load()
      }}
    >
      <summary>Saved file inspections</summary>
      <p>
        ReelFiles reuses matching MediaInfo results on this device, even when Remember connections is off.
        Choose Reinspect tracks on a file to refresh it.
      </p>
      <ErrorNote message={error} />
      {stats?.available === false ? (
        <p className="notice">
          Local storage is unavailable. Inspections still work for the current results.
        </p>
      ) : (
        <div className="between wrap">
          <span>
            {busy ? (
              <Spin />
            ) : (
              stats && stats.count + (stats.count === 1 ? ' saved inspection' : ' saved inspections')
            )}
          </span>
          <button disabled={busy || !stats?.count} onClick={() => load(true)}>
            <Trash2 /> Clear saved inspections
          </button>
        </div>
      )}
    </details>
  )
}

export function Connections({ state, setState, back, casts = false, initialGroup, openCatalog }) {
  const [attempts, setAttempts] = useState({})
  const [adding, setAdding] = useState('')
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function change(route, body = {}, form) {
    setAdding(body.preset || '')
    setBusy(true)
    setError('')
    try {
      setState(await api(route, body))
      form?.reset()
      if (body.preset) setAttempts({ ...attempts, [body.preset]: null })
      return true
    } catch (e) {
      if (body.preset) setAttempts({ ...attempts, [body.preset]: e.message })
      else setError(e.message)
    } finally {
      setBusy(false)
      setAdding('')
    }
  }
  const saving = (
    <div className="saving">
      <label className="check">
        <input
          type="checkbox"
          checked={state.remember}
          disabled={busy || state.settingsLocked}
          onChange={() => change('remember', { enabled: !state.remember })}
        />
        Remember connections on this computer
      </label>
      <p>
        {state.settingsWarning ||
          (state.protectedSettings
            ? state.remember
              ? 'Connections are encrypted with OS storage. Uncheck to remove the saved copy.'
              : 'Remember encrypts keys and URLs with OS storage. Otherwise they last until you quit.'
            : state.remember
              ? 'Browser server connections are unencrypted. Uncheck to remove the saved copy.'
              : 'Use the desktop app for encrypted storage. This browser server saves keys and URLs unencrypted on this computer.')}
      </p>
    </div>
  )
  if (casts) return <Casts {...{ state, busy, change, back, saving, error }} />
  return (
    <div className="page">
      <div className="between">
        <h1>Sources</h1>
        <button className="primary" onClick={back}>
          Browse files <ArrowRight />
        </button>
      </div>
      <AccountSettings {...{ state, busy, change }} />
      <MetadataSettings {...{ state, busy, change }} />
      <SavedInspections />
      <QuickAdd {...{ attempts, state, initialGroup, openCatalog, adding, busy, change }} />
      {error && (
        <Modal title="Couldn’t update sources" close={() => setError('')}>
          <ErrorNote message={error} />
        </Modal>
      )}
      <SourceSettings {...{ state, busy, change, openCatalog }} />
      {saving}
    </div>
  )
}
