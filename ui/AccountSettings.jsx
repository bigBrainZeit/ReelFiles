import React from 'react'
import { Cloud, Check } from 'lucide-react'

export function AccountSettings({ state, busy, change }) {
  function connect(e) {
    e.preventDefault()
    const form = e.currentTarget
    change('account', { token: form.elements.token.value }, form)
  }
  return (
    <>
      {' '}
      <div className="card">
        <h3>
          <Cloud />
          Real-Debrid
        </h3>
        {state.connected ? (
          <div className="between">
            <span className="good">
              <Check />
              Connected
            </span>
            <button disabled={busy} onClick={() => change('account', { token: '' })}>
              Disconnect
            </button>
          </div>
        ) : (
          <>
            <p>
              Connect with your{' '}
              <a href="https://real-debrid.com/apitoken" target="_blank" rel="noreferrer">
                personal API token
              </a>{' '}
              to add torrents, browse transfers and unlock selected files.
            </p>
            <form className="line" onSubmit={connect}>
              <input
                type="password"
                autoComplete="off"
                name="token"
                aria-label="Real-Debrid API token"
                placeholder="Real-Debrid API token"
                required
              />
              <button disabled={busy}>Connect</button>
            </form>
          </>
        )}
      </div>
      <details className="card checker">
        <summary>
          Real-Debrid cache checks · {state.checker ? 'StremThru connected' : 'Optional StremThru setup'}
        </summary>
        <p>
          Source reports and library matches work without StremThru. For an extra check, use a trusted
          StremThru server with the Real-Debrid store configured for your proxy user. Choose a one-time check
          or enable automatic checks for this session above the results. Both send torrent hashes to that
          server. Use your proxy login and keep your Real-Debrid key separate.
        </p>
        {state.checker ? (
          <button disabled={busy} onClick={() => change('checker', { remove: true })}>
            Disconnect StremThru
          </button>
        ) : (
          <form
            className="wrap"
            onSubmit={(e) => {
              e.preventDefault()
              change('checker', Object.fromEntries(new FormData(e.target)), e.target)
            }}
          >
            <input
              required
              name="address"
              type="url"
              aria-label="StremThru server"
              placeholder="https://your-stremthru-server"
            />
            <input
              required
              name="username"
              aria-label="Proxy username"
              placeholder="Proxy username"
              autoComplete="off"
            />
            <input
              required
              name="password"
              aria-label="Proxy password"
              type="password"
              placeholder="Proxy password"
              autoComplete="off"
            />
            <button disabled={busy}>Connect StremThru</button>
          </form>
        )}
      </details>
    </>
  )
}
