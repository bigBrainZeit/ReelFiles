import '@fontsource-variable/inter'
import './style.css'
import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Check, X } from 'lucide-react'
import { api, Modal, Spin, ErrorNote } from './common.jsx'
import { useNavigation } from './navigation.js'
import { Downloads } from './Downloads.jsx'
import { Watch } from './Watch.jsx'
import { useInspection } from './Inspection.jsx'
import { useAvailability } from './Availability.jsx'
import { useSaved, Saved, StarButton, bookmark } from './Saved.jsx'
import { Search, EpisodePicker } from './Search.jsx'
import { Catalogs } from './Catalogs.jsx'
import { Files } from './Files.jsx'
import { Connections } from './Connections.jsx'
import { Details } from './Details.jsx'
import { CastForm } from './Casts.jsx'
import { Library } from './Library.jsx'
import { Torrent } from './Torrent.jsx'
import { Header, Home, Hero } from './Browse.jsx'
import { useComparison } from './useComparison.js'
import { useFileActions } from './useFileActions.js'

function App() {
  const [seriesChoice, setSeriesChoice] = useState(null)
  function chooseTitle(t) {
    if (t.type === 'series') setSeriesChoice(t)
    else browse(t)
  }
  const [state, setState] = useState()
  const [notice, notify] = useState(),
    [error, fail] = useState('')
  const saved = useSaved(fail)
  const [savedOpen, showSaved] = useState(false)
  function leave() {
    setSeriesChoice(null)
    showSaved(false)
    detail(null)
    open(null)
    send(null)
    player(null)
    fail('')
  }
  function dismissPlayback() {
    if (!watch) return false
    player(null)
    return true
  }
  const nav = useNavigation(leave, () => status.testing, dismissPlayback)

  const { route, push, redraw, go, libraryVisited, sourceGroup } = nav
  const { page, view } = route
  const { title, rows, states, version } = view
  const status = useAvailability(
    state,
    version,
    rows,
    Object.values(states).some((s) => s.loading),
    title,
  )

  const {
    chosen,
    detail,
    watch,
    player,
    cast,
    send,
    torrent,
    open,
    working,
    revision,
    measured,
    setMeasured,
    replace,
    act,
    changed,
    additional,
  } = useFileActions({ nav, status, setState, fail, notify })
  const { browse, retry } = useComparison({ nav, state, saved, detail, fail })
  const selection = chosen || route.selected
  const selected =
    selection &&
    (status.results.find((item) => item.id === selection.id) || measured[selection.id] || selection)
  const inspection = useInspection(
    status.results,
    version,
    page === 'Browse',
    working || status.testing,
    replace,
    fail,
  )
  function reopen({ search, file }) {
    showSaved(false)
    if (file?.transferId) {
      if (!state.connected) return fail('Connect Real-Debrid under Sources to reopen this transfer.')
      open(file.transferId, file)
    } else browse(search, file)
  }
  useEffect(() => {
    api('state')
      .then(setState)
      .catch((e) => fail(e.message))
  }, [])
  useEffect(() => {
    if (!state || !window.reelUpdates) return
    const id = setTimeout(() => window.reelUpdates.ready(), 1800)
    return () => clearTimeout(id)
  }, [!!state])
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => notify(null), 4500)
    return () => clearTimeout(t)
  }, [notice])
  function setup() {
    go('Sources')
  }
  if (!state) return <div className="wait">{error ? <ErrorNote message={error} /> : <Spin />}</div>
  const home = page === 'Browse' && !title
  const search = <Search key={route.index} browse={chooseTitle} snapshot={route.search} />
  const notification = notice && (
    <div role="status" className="toast">
      <Check />
      {notice}
      <button className="icon" aria-label="Dismiss" onClick={() => notify(null)}>
        <X />
      </button>
    </div>
  )
  return (
    <Downloads notification={notification}>
      <Header {...{ page, go, state, nav }} search={!home && search} />
      <main>
        {state.settingsWarning && (
          <p className="notice contain" role="alert">
            {state.settingsWarning}
          </p>
        )}
        {home && (
          <Home
            search={search}
            go={go}
            savedList={() => showSaved(true)}
            connected={state.sources.some((s) => s.enabled && s.kind !== 'catalog')}
          />
        )}
        {page === 'Browse' && title && (
          <>
            <Hero
              {...{ title, states, setup, saved }}
              changeEpisode={() => setSeriesChoice(title)}
              savedList={() => showSaved(true)}
            />
            <div className="contain">
              <Files
                key={version}
                preferences={view.preferences}
                retry={retry}
                rows={status.results}
                status={status}
                general={title.type === 'general'}
                series={title.type === 'series'}
                reload={() => browse(title, null, true)}
                actions={{
                  open,
                  detail: (row, folder = false) => push({ selected: row, folder, scroll: window.scrollY }),
                  act,
                  inspection,
                  working,
                }}
                {...{ setup, states }}
              />
            </div>
          </>
        )}
        {page === 'Catalogs' && (
          <Catalogs
            sources={state.sources}
            choose={chooseTitle}
            setup={() => go('Sources', 'Catalogs')}
            selection={route.catalog}
            setSelection={(catalog) => {
              route.catalog = catalog
              redraw()
            }}
          />
        )}
        {(page === 'Library' || libraryVisited) && state.connected && (
          <div hidden={page !== 'Library'}>
            <Library
              active={page === 'Library'}
              scroll={route.scroll}
              connected={state.connected}
              setup={setup}
              open={open}
              revision={revision}
              savedList={() => showSaved(true)}
            />
          </div>
        )}
        {page === 'Library' && !state.connected && (
          <Library connected={false} setup={setup} savedList={() => showSaved(true)} />
        )}
        {(page === 'Sources' || page === 'Casts') && (
          <Connections
            key={page}
            state={state}
            initialGroup={sourceGroup}
            openCatalog={(id) => push({ page: 'Catalogs', catalog: { id, index: 0 } })}
            casts={page === 'Casts'}
            setState={(data) => {
              if (!data.connected) setMeasured({})
              setState(data)
            }}
            back={() => go('Browse')}
          />
        )}
      </main>
      {seriesChoice && (
        <EpisodePicker
          series={seriesChoice}
          close={() => setSeriesChoice(null)}
          choose={(title) => {
            setSeriesChoice(null)
            browse(title)
          }}
        />
      )}
      {savedOpen && <Saved saved={saved} close={() => showSaved(false)} reopen={reopen} />}
      {torrent && (
        <Torrent
          key={torrent.id}
          id={torrent.id}
          target={torrent.target}
          request={torrent.request}
          act={act}
          working={working}
          measured={measured}

          additional={additional}
          detail={detail}
          close={() => open(null)}
          changed={changed}
        />
      )}

      {selected && (chosen || !torrent) && (
        <Details
          key={selected.id}
          row={selected}
          folder={route.folder && !chosen}
          star={<StarButton saved={saved} item={bookmark(title, selected)} />}
          desktop={state.desktop}
          inspecting={inspection.active}
          preview={{
            status,
            replace,
            open: (id) => {
              detail(null)
              open(id, selected)
            },
          }}
          close={() => (chosen ? detail(null) : history.back())}
          connected={state.connected}
          {...{ act, working, setup }}
        />
      )}
      {watch && (
        <Watch
          item={watch}
          act={act}
          desktop={state.desktop}
          remember={saved.recording}
          close={() => player(null)}
        />
      )}
      {cast && (
        <CastForm
          row={cast}
          close={() => send(null)}
          submit={(video) => {
            send(null)
            act('cast', cast, video)
          }}
        />
      )}
      {error && (
        <Modal title="Couldn’t complete the action" close={() => fail('')}>
          <ErrorNote message={error} />
        </Modal>
      )}
    </Downloads>
  )
}
createRoot(document.querySelector('#root')).render(<App />)
