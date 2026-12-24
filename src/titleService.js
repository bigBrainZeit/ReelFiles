import { jsonRequest, Problem } from './http.js'
import { cinemetaProvider } from './cinemeta.js'
import { tmdbProvider, tvdbProvider } from './metadataProviders.js'
import { titleCache } from './titleCache.js'

const labels = { tmdb: 'TMDB', tvdb: 'TVDB', cinemeta: 'Cinemeta' }
const defaults = { order: Object.keys(labels), language: 'en' }
const imdb = (id) => typeof id === 'string' && /^tt\d{5,12}$/.test(id)
const native = (id) => typeof id === 'string' && /^[1-9]\d{0,11}$/.test(id)
const credentials = ['tmdbKey', 'tmdbToken', 'tvdbKey', 'tvdbPin']

export function validMetadata(value) {
  return (
    Array.isArray(value?.order) &&
    value.order.length === 3 &&
    defaults.order.every((k) => value.order.includes(k)) &&
    typeof value.language === 'string' &&
    /^[a-z]{2}$/.test(value.language) &&
    credentials.every(
      (k) =>
        value[k] === undefined || (typeof value[k] === 'string' && /^[\x21-\x7e]{1,2048}$/.test(value[k])),
    ) &&
    !(value.tmdbKey && value.tmdbToken) &&
    (!value.tvdbPin || !!value.tvdbKey)
  )
}
function update(config, body) {
  const next = { ...config, order: body.order ?? config.order, language: body.language ?? config.language }
  if (body.removeTmdb || body.tmdbKey || body.tmdbToken) {
    delete next.tmdbKey
    delete next.tmdbToken
  }
  if (body.removeTvdb || body.tvdbKey) {
    delete next.tvdbKey
    delete next.tvdbPin
  }
  if (body.removePin) delete next.tvdbPin
  for (const key of credentials) {
    if (body[key]) next[key] = typeof body[key] === 'string' ? body[key].trim() : body[key]
  }
  if (!validMetadata(next))
    throw new Problem(
      'Check the provider order, language and credentials. Use only one TMDB credential and supply a TVDB key with a PIN.',
    )
  return next
}

function checkType(type) {
  if (!['movie', 'series'].includes(type)) throw new Problem('Select movies or series.')
}

export function createTitleService(configPath, request = jsonRequest) {
  const cache = titleCache(configPath)
  const timed = (url, options) => request(url, { ...options, signal: AbortSignal.timeout(8000) })
  let active,
    revision = 0
  function build(config = defaults) {
    const { order, language, tmdbKey, tmdbToken, tvdbKey, tvdbPin } = config
    const providers = {
      cinemeta: cinemetaProvider(timed),
      tmdb: (tmdbKey || tmdbToken) && tmdbProvider(config, timed),
      tvdb: tvdbKey && tvdbProvider(config, timed),
    }
    const enabled = order.filter((key) => providers[key])
    const state = {
      order,
      language,
      tmdb: tmdbToken ? 'token' : tmdbKey ? 'key' : '',
      tvdb: !!tvdbKey,
      pin: !!tvdbPin,
      provider: labels[enabled[0]],
    }

    async function lookup(load) {
      const failed = []
      for (const key of enabled) {
        try {
          const value = await load(key)
          if (Array.isArray(value) ? value.length : value?.id && value.name) {
            const info = { provider: labels[key] }
            if (failed.length)
              info.metadataWarning = failed.join(', ') + ' unavailable. Showing ' + labels[key] + ' instead.'
            return Array.isArray(value) ? value.map((v) => ({ ...v, ...info })) : { ...value, ...info }
          }
        } catch {
          failed.push(labels[key])
        }
      }
      if (failed.length === enabled.length)
        throw new Problem('Metadata providers unavailable. Check your connection and metadata settings.', 502)
      return null
    }
    function fetchTitle(read, key, type, id) {
      const ids = imdb(id) ? { id } : { [key + 'Id']: id }
      return read(key, language, type, id, () => providers[key].title(type, ids))
    }
    async function episodes(id, season = 1, read = cache.reader(), selected, episode) {
      if (!imdb(id) || !Number.isInteger(season) || season < 0 || season > 9999)
        throw new Problem('Invalid series ID or season.')
      return (
        (await lookup(async (key) => {
          const getSeries = () =>
            selected?.provider === labels[key] ? selected : fetchTitle(read, key, 'series', id)
          const items =
            key === 'cinemeta'
              ? (await getSeries())?.episodes.filter((e) => e.season === season)
              : await read(key, language, 'season/' + season, id, async () => {
                  const series = await getSeries()
                  if (!series) return []
                  return providers[key].episodes(series, season)
                })
          return episode ? items?.filter((e) => e.episode === episode) : items
        })) || []
      )
    }
    async function title({ type, id, tmdbId, tvdbId, season, episode }) {
      checkType(type)
      const read = cache.reader()
      let data
      if (imdb(id)) {
        data = await lookup((key) => fetchTitle(read, key, type, id))
      } else {
        const key = tmdbId ? 'tmdb' : 'tvdb'
        const number = tmdbId || tvdbId
        if (id || (tmdbId && tvdbId) || !native(number) || !providers[key])
          throw new Problem('Choose a valid title from a connected provider.')
        const match = await fetchTitle(read, key, type, number)
        if (match?.id) data = { ...match, provider: labels[key] }
      }
      if (!data)
        throw new Problem('No matching IMDb title was found. Try another result or search by IMDb ID.')
      const { episodes: all, ...details } = data
      if (type === 'series' && Number.isInteger(episode) && episode > 0 && Number.isInteger(season)) {
        const [info] = await episodes(data.id, season, read, data, episode).catch(() => [])
        details.episodeInfo = info
      }
      return details
    }
    async function search(type, query) {
      checkType(type)
      const id = query.match(/(?:^|imdb\.com\/title\/)(tt\d{5,12})(?:[/?]|$)/)?.[1]
      if (id) return [await title({ type, id }).catch(() => ({ id, type, name: id }))]
      const direct = query.match(/^(tmdb|tvdb):([1-9]\d{0,11})$/i)
      if (direct) return [await title({ type, [direct[1].toLowerCase() + 'Id']: direct[2] })]
      return (await lookup((key) => providers[key].search(type, query))) || []
    }
    return { config, state, providers, search, title, episodes }
  }
  return {
    configure(config) {
      active = build(config)
    },
    async save(body, persist) {
      const current = active
      const next = build(update(current.config, body))
      for (const key of ['tmdb', 'tvdb']) {
        if (
          next.providers[key] &&
          credentials.some((k) => k.startsWith(key) && next.config[k] !== current.config[k])
        ) {
          await next.providers[key].check()
        }
      }
      if (active !== current) throw new Problem('Metadata settings changed. Reopen Sources and try again.')
      await persist({ metadata: next.config })
      active = next
      revision++
    },
    state: () => ({ ...active.state, revision }),
    search: (type, query) => active.search(type, query),
    title: (body) => active.title(body),
    episodes: (id, season) => active.episodes(id, season),
    stats: cache.stats,
    close: cache.close,
  }
}
