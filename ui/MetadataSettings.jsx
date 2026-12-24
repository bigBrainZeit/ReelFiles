import React, { useState } from 'react'
import { Trash2, Check } from 'lucide-react'
import { api, ErrorNote, Spin } from './common.jsx'
import tmdbLogo from './tmdb.svg'
import './metadataSettings.css'

const providers = { tmdb: 'TMDB', tvdb: 'TheTVDB', cinemeta: 'Cinemeta' }
const languages = new Intl.DisplayNames('en', { type: 'language' })
const choices =
  'ar bg ca cs da de el en es et fa fi fr he hi hr hu id it ja ko lt lv ms nl no pl pt ro ru sk sl sr sv th tr uk vi zh'
    .split(' ')
    .sort((a, b) => languages.of(a).localeCompare(languages.of(b)))

function Secret({ name, label, connected, disabled }) {
  return (
    <label>
      {label}
      <input
        type="password"
        autoComplete="off"
        disabled={disabled}
        name={name}
        placeholder={connected ? 'Connected · enter to replace' : 'Optional'}
      />
    </label>
  )
}

export function MetadataSettings({ state, busy, change }) {
  const { metadata: m } = state
  const [order, reorder] = useState(m.order)
  const [remove, setRemove] = useState({})
  const [saved, showSaved] = useState(false)
  const [stats, showStats] = useState()
  const [error, fail] = useState('')
  const [reading, wait] = useState(false)
  function move(index, key) {
    const next = [...order]
    next[next.indexOf(key)] = next[index]
    next[index] = key
    reorder(next)
  }
  async function submit(e) {
    e.preventDefault()
    const form = e.currentTarget
    showSaved(false)
    if (await change('metadata-settings', { ...Object.fromEntries(new FormData(form)), order, ...remove })) {
      form.reset()
      setRemove({})
      showSaved(true)
    }
  }
  async function load(clear = false) {
    if (
      clear &&
      !confirm(
        'Clear saved title and episode details on this device? Open comparisons and saved file inspections will stay available.',
      )
    )
      return
    wait(true)
    fail('')
    try {
      showStats(await api('metadata-cache', { clear }))
    } catch (e) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }
  function forget(key, label) {
    return (
      <label className="check">
        <input
          type="checkbox"
          checked={!!remove[key]}
          onChange={(e) => setRemove({ ...remove, [key]: e.target.checked })}
        />
        {label}
      </label>
    )
  }
  return (
    <details
      className="card checker metadata-settings"
      onToggle={(e) => {
        if (e.currentTarget.open) load()
      }}
    >
      <summary>
        Metadata · {m.provider} · {languages.of(m.language)}
      </summary>
      <p>
        Search and title details use the first connected provider that returns a match. Cinemeta works without
        an account and uses its own language.
      </p>
      <form onSubmit={submit} onChange={() => showSaved(false)}>
        <fieldset disabled={busy}>
          <div className="metadata-fields">
            {order.map((key, i) => (
              <label key={i}>
                {['Preferred provider', 'First fallback', 'Second fallback'][i]}
                <select value={key} onChange={(e) => move(i, e.target.value)}>
                  {Object.entries(providers).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label>
              Metadata language
              <select key={m.language} name="language" defaultValue={m.language}>
                {[...new Set([...choices, m.language])].map((code) => (
                  <option key={code} value={code}>
                    {languages.of(code)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <section>
            <div className="between wrap">
              <h3>TMDB</h3>
              {m.tmdb && forget('removeTmdb', 'Disconnect TMDB')}
            </div>
            <p>
              Enter either credential from your{' '}
              <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noreferrer">
                TMDB account
              </a>
              .
            </p>
            <div className="metadata-fields pair">
              <Secret
                name="tmdbToken"
                label="TMDB Read Access Token"
                disabled={remove.removeTmdb}
                connected={m.tmdb === 'token'}
              />
              <Secret
                name="tmdbKey"
                label="TMDB API Key"
                disabled={remove.removeTmdb}
                connected={m.tmdb === 'key'}
              />
            </div>
            <div className="metadata-credit" aria-label="TMDB credits">
              <img src={tmdbLogo} width="52" height="38" alt="TMDB" />
              <small>
                This product uses the TMDB API but is not endorsed or certified by TMDB.
                <br />
                Logo by Travis Bell ·{' '}
                <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">
                  CC BY-SA 4.0
                </a>
              </small>
            </div>
          </section>
          <section>
            <div className="between wrap">
              <h3>TheTVDB</h3>
              {m.tvdb && forget('removeTvdb', 'Disconnect TVDB')}
            </div>
            <p>
              Data provided by{' '}
              <a href="https://thetvdb.com/api-information" target="_blank" rel="noreferrer">
                TheTVDB
              </a>
              . Include a subscriber PIN if your key requires one. A replacement key clears the old PIN.
            </p>
            <div className="metadata-fields pair">
              <Secret name="tvdbKey" label="TVDB API Key" disabled={remove.removeTvdb} connected={m.tvdb} />
              <Secret
                name="tvdbPin"
                label="TVDB subscriber PIN"
                disabled={remove.removeTvdb || remove.removePin}
                connected={m.pin}
              />
            </div>
            {m.pin && !remove.removeTvdb && forget('removePin', 'Remove PIN')}
          </section>
          <div>
            <div className="wrap">
              <button className="primary">{busy && <Spin />}Save metadata settings</button>
              {saved && (
                <span className="good" role="status">
                  <Check />
                  Settings applied
                </span>
              )}
            </div>
            <p>
              {!state.remember
                ? 'Changes last until you quit. Turn on Remember connections to keep them.'
                : state.protectedSettings
                  ? 'Settings are saved with OS encryption.'
                  : 'Remember connections is on. This browser server saves keys unencrypted on this computer.'}
            </p>
          </div>
        </fieldset>
      </form>
      <section>
        <h3>Title and episode cache</h3>
        <p>
          Details stay on this device for 24 hours, even with Remember connections off. File inspections are
          stored separately.
        </p>
        <ErrorNote message={error} />
        {stats?.available === false ? (
          <p className="notice">Local metadata storage is unavailable.</p>
        ) : (
          <div className="between wrap">
            <span role="status">
              {reading ? (
                <Spin />
              ) : (
                stats && stats.count + (stats.count === 1 ? ' cached entry' : ' cached entries')
              )}
            </span>
            <button disabled={reading || !stats?.count} onClick={() => load(true)}>
              <Trash2 />
              Clear metadata cache
            </button>
          </div>
        )}
      </section>
    </details>
  )
}
