import { useEffect, useRef } from 'react'
import { api } from './common.jsx'
import { comparison } from './navigation.js'

export function useComparison({ nav, state, saved, detail, fail }) {
  const { route, latest, push, redraw } = nav
  const { page, view } = route
  const { title } = view
  const providerKey = JSON.stringify(
    state?.sources.filter((s) => s.kind !== 'catalog').map((s) => [s.id, s.enabled]),
  )
  const serial = useRef(0)
  useEffect(() => {
    if (page === 'Browse' && title && state && view.providers !== providerKey) browse(title, null, true)
  }, [page, view, providerKey])
  const metadataVersion = state?.metadata?.revision
  useEffect(() => {
    if (
      page !== 'Browse' ||
      !title?.id ||
      title.type === 'general' ||
      view.metadataVersion === metadataVersion
    )
      return
    let active = true
    const { type, id, season, episode } = title
    view.title = { ...title, loadingMetadata: true, metadataWarning: '' }
    redraw()
    api('title', { type, id, season, episode })
      .then((details) => {
        if (!active) return
        const aliases = [...new Set([...(details.aliases || []), title.name])].filter(
          (name) => name !== details.name && name !== id,
        )
        view.title = { ...details, season, episode, aliases }
        view.metadataVersion = metadataVersion
        redraw()
      })
      .catch(() => {
        if (!active) return
        view.title = {
          ...title,
          loadingMetadata: false,
          metadataWarning: 'More details are unavailable. You can still compare files.',
        }
        redraw()
      })
    return () => {
      active = false
    }
  }, [page, view, metadataVersion])
  function browse(t, favorite, refresh = false) {
    const next = comparison(t, ++serial.current, refresh ? { ...view.preferences } : {})
    next.providers = providerKey
    if (!refresh) {
      saved.record(t)
      push({ page: 'Browse', view: next })
    } else {
      delete route.selected
      route.view = next
      redraw()
    }
    const providers = state.sources.filter(
      (s) =>
        s.enabled &&
        (s.kind === 'prowlarr' ||
          (t.id && s.kind === 'addon' && (!s.streamTypes || s.streamTypes.includes(t.type)))),
    )
    const started = latest.current
    Promise.all(providers.map((s) => loadSource(next, s))).then(() => {
      if (!favorite || latest.current !== started || latest.current.view !== next) return
      const matches = next.rows.filter(
        (r) =>
          r.file === favorite.file &&
          (favorite.sourceRef ? r.sourceRef === favorite.sourceRef : r.source === favorite.source) &&
          (!favorite.hash || r.hash === favorite.hash) &&
          (favorite.fileIdx == null || r.fileIdx === favorite.fileIdx),
      )
      if (
        matches.length === 1 &&
        !Object.values(next.states).some((s) => s.error && s.label === favorite.source)
      )
        detail(matches[0])
      else
        fail(
          matches.length > 1
            ? 'Several files match this favorite. Choose the exact file from the results.'
            : 'Could not verify this saved file. Other results are shown.',
        )
    })
  }
  async function loadSource(target, source) {
    const { id, label } = source
    const t = target.title
    const series = t.type === 'series'
    const video = t.id ? t.type + '/' + t.id + (series ? ':' + t.season + ':' + t.episode : '') : ''
    const query =
      t.name +
      (series ? ' S' + String(t.season).padStart(2, '0') + 'E' + String(t.episode).padStart(2, '0') : '')
    target.states = { ...target.states, [id]: { id, label, loading: true } }
    redraw()
    try {
      const files = await api('search', { id, query, video })
      target.rows = [...target.rows, ...files]
      target.states = { ...target.states, [id]: { id, label, count: files.length } }
    } catch (e) {
      target.states = { ...target.states, [id]: { id, label, error: e.message } }
    }
    if (latest.current.view === target) redraw()
  }
  return { browse, retry: (source) => loadSource(view, source) }
}
