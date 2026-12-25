import { useState } from 'react'
import { api } from './common.jsx'

export function useFileActions({ nav, status, setState, fail, notify }) {
  const { route, latest, redraw, go } = nav
  const { view } = route
  const [chosen, detail] = useState(null),
    [watch, player] = useState(),
    [cast, send] = useState(),
    [torrent, setTorrent] = useState()
  function open(id, target, request) {
    setTorrent(id ? { id, target, request } : null)
  }
  const [working, busy] = useState(null)
  const [revision, revise] = useState(0)
  const [measured, setMeasured] = useState({})
  function replace(data) {
    view.rows = view.rows.map((x) => (x.id === data.id ? data : x))
    if (data.transferId) setMeasured((prev) => ({ ...prev, [data.id]: data }))
    detail((prev) => (prev?.id === data.id ? data : prev))
    redraw()
  }

  function changed(data) {
    revise((x) => x + 1)
    status.check()
    if (data) {
      setState(data)
      open(null)
      notify('Removed transfer from Real-Debrid')
    }
  }
  function additional(id, target) {
    changed()
    open(id, target)
  }
  async function act(action, row, video, { magnet, request } = {}) {
    if (working != null)
      return fail('Another file action is still running. Wait for it to finish and try again.')
    if (action === 'cast' && video === undefined) {
      send(row)
      return
    }
    if (
      action === 'add' &&
      !request &&
      !confirm(
        (row.pack
          ? 'Add the full torrent to Real-Debrid?'
          : 'Add this torrent to your Real-Debrid account?') +
          ' You can choose files once metadata is ready.',
      )
    )
      return
    busy(row.id)
    fail('')
    try {
      const external = action === 'vlc' || action === 'mpv'
      const endpoint = external ? 'player' : action === 'watch' ? 'play' : action
      const data = await api(endpoint, {
        id: row.id,
        video,
        ...(external && { player: action }),
        ...(magnet && { magnet, confirm: true }),
      })
      if (latest.current !== route && action !== 'inspect') {
        if (action === 'add') {
          revise((n) => n + 1)
          notify('Transfer added · Open Library to select files')
        }
        if (action === 'cast') setState(data)
        return
      }
      if (external) {
        player(null)
        notify('Opened in ' + (action === 'vlc' ? 'VLC' : 'mpv') + ' · Keep ReelFiles running')
      }
      if (action === 'inspect') {
        replace(data)
        notify('Tracks inspected · ' + data.subs.length + ' subtitle tracks found')
      }
      if (action === 'watch') {
        player({ ...row, ...data })
      }
      if (action === 'add') {
        detail(null)
        open(data.id, magnet ? undefined : row, request)
        changed()
      }
      if (action === 'cast') {
        setState(data)
        go('Casts')
      }
    } catch (e) {
      fail(e.message)
    } finally {
      busy(null)
    }
  }

  return {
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
  }
}
