import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'

export function comparison(title, version = 0, preferences = {}) {
  return { title, version, preferences, rows: [], states: {} }
}

export function useNavigation(leave, locked, dismissPlayback) {
  const [libraryVisited, visitLibrary] = useState(false)
  const [sourceGroup, setSourceGroup] = useState('All')
  const [route, show] = useState(() => ({
    page: 'Browse',
    view: comparison(),
    catalog: {},
    search: {},
    scroll: 0,
    index: 0,
  }))
  const stack = useRef([route])
  const latest = useRef(route)
  const [, update] = useState(0)
  function redraw() {
    update((x) => x + 1)
  }
  const restore = useEffectEvent(visit)
  const blocked = useEffectEvent(locked)
  const closePlayer = useEffectEvent(dismissPlayback)
  function visit(next) {
    latest.current.scroll = window.scrollY
    latest.current = next
    leave()
    show(next)
  }
  function push(changes) {
    const index = route.index + 1
    const next = {
      page: route.page,
      view: route.view,
      catalog: route.catalog,
      search: { ...route.search, opened: false },
      scroll: 0,
      ...changes,
      index,
    }
    stack.current.splice(index, Infinity, next)
    history.pushState({ reel: index }, '')
    visit(next)
    // Keep only recent file comparisons in memory.
    if (index >= 50) stack.current[index - 50] = null
  }
  function go(p, group = 'All') {
    if (p === 'Home') {
      push({ page: 'Browse', view: comparison(), search: {} })
      return
    }
    if (p === 'Library') visitLibrary(true)
    if (p === 'Sources') setSourceGroup(group)
    if (p === route.page && !route.selected) {
      window.scrollTo(0, 0)
      return
    }
    push({ page: p, scroll: scrollFor(p) })
  }

  function scrollFor(page) {
    return (
      stack.current
        .slice(0, route.index)
        .findLast(
          (item) => item?.page === page && (page !== 'Browse' || item.view === route.view) && !item.selected,
        )?.scroll || 0
    )
  }
  useLayoutEffect(() => {
    window.scrollTo(0, route.scroll)
  }, [route])
  useLayoutEffect(() => {
    history.scrollRestoration = 'manual'
    history.replaceState({ reel: 0 }, '')
  }, [])
  useEffect(() => {
    function pop(e) {
      const index = e.state?.reel
      if (index == null) return
      if (blocked() || (index < latest.current.index && closePlayer()) || !stack.current[index]) {
        history.go(latest.current.index - index)
        return
      }
      if (index !== latest.current.index) restore(stack.current[index])
    }
    function shortcut(e) {
      if (e.defaultPrevented || e.ctrlKey || e.shiftKey) return
      const back = (e.altKey && e.key === 'ArrowLeft') || (e.metaKey && e.key === '[')
      const forward = (e.altKey && e.key === 'ArrowRight') || (e.metaKey && e.key === ']')
      if (!back && !forward) return
      e.preventDefault()
      if (blocked() || (back && closePlayer())) return
      if (stack.current[latest.current.index + (back ? -1 : 1)]) history.go(back ? -1 : 1)
    }
    window.addEventListener('popstate', pop)
    window.addEventListener('keydown', shortcut)
    return () => {
      window.removeEventListener('popstate', pop)
      window.removeEventListener('keydown', shortcut)
    }
  }, [])
  return {
    route,
    latest,
    push,
    redraw,
    back: !!stack.current[route.index - 1],
    forward: !!stack.current[route.index + 1],
    go,
    libraryVisited,
    sourceGroup,
  }
}
