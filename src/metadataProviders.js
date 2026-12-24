import { jsonRequest, Problem } from './http.js'

const items = (value) => (Array.isArray(value) ? value.filter(Boolean) : [])
const text = (value) => (typeof value === 'string' ? value.trim() : '')
const unique = (values) => [...new Set(values.map(text).filter(Boolean))]
const imdb = (value) => (/^tt\d{5,12}$/.test(text(value)) ? text(value) : undefined)
const numericId = (value) =>
  (typeof value === 'string' || typeof value === 'number') && /^[1-9]\d{0,11}$/.test(value)
    ? String(value)
    : undefined
const validType = (type) => type === 'movie' || type === 'series'
const validSeason = (n) => Number.isInteger(n) && n >= 0 && n <= 9999
const validEpisode = (n) => Number.isInteger(n) && n > 0 && n <= 99999
const seasons = (values) => [...new Set(values.filter(validSeason))].sort((a, b) => a - b)
const minutes = (n) => (Number.isInteger(n) && n > 0 ? n : undefined)
const date = (value) => (/^\d{4}-\d\d-\d\d$/.test(text(value)) ? value : '')
const year = (value) => String(value || '').match(/^\d{4}/)?.[0] || ''
const videoId = (key) => (/^[\w-]{11}$/.test(text(key)) ? text(key) : '')
const rating = (n) => (Number.isFinite(n) && n > 0 && n <= 10 ? n.toFixed(1) : '')

async function send(request, service, url, options) {
  try {
    return await request(url.href, options)
  } catch (error) {
    const code = error.message?.match(/^Service returned HTTP (\d{3})/)?.[1]
    if (code === '404' && !options.method) return null
    if (['401', '403'].includes(code)) throw new Problem(service + ' rejected the credentials.', 502)
    if (code === '429') throw new Problem(service + ' request limit reached. Try again later.', 502)
    throw new Problem(service + (error.name === 'TimeoutError' ? ' timed out.' : ' request failed.'), 502)
  }
}

function tmdbImage(path, width = 342) {
  return /^\/[\w-]+\.(jpg|png|webp)$/i.test(text(path)) ? 'https://image.tmdb.org/t/p/w' + width + path : ''
}

function tmdbCard(m, type) {
  return {
    id: imdb(m.external_ids?.imdb_id || m.imdb_id),
    tmdbId: numericId(m.id),
    tvdbId: numericId(m.external_ids?.tvdb_id),
    type,
    name: text(m.title || m.name || m.original_title || m.original_name),
    originalName: text(m.original_title || m.original_name),
    year: year(m.release_date || m.first_air_date),
    released: date(m.release_date || m.first_air_date),
    poster: tmdbImage(m.poster_path),
    background: tmdbImage(m.backdrop_path, 1280),
    rating: rating(m.vote_average),
    ratingSource: rating(m.vote_average) ? 'TMDB' : '',
    description: text(m.overview),
  }
}

export function tmdbProvider({ language = 'en', tmdbKey, tmdbToken }, request = jsonRequest) {
  async function get(path, params = {}) {
    const url = new URL('https://api.themoviedb.org/3/' + path)
    url.search = new URLSearchParams(params)
    const headers = {}
    if (tmdbToken) headers.Authorization = 'Bearer ' + tmdbToken
    else if (tmdbKey) url.searchParams.set('api_key', tmdbKey)
    else throw new Problem('Enter a TMDB API key or read access token.')
    const result = await send(request, 'TMDB', url, { headers })
    if (result?.success === false && path !== 'authentication')
      throw new Problem('TMDB rejected the request.', 502)
    return result
  }

  const resource = (type) => (type === 'movie' ? 'movie' : 'tv')
  async function resolve(type, ids) {
    if (!validType(type) || (ids.id && !imdb(ids.id))) return
    if (ids.tmdbId) return numericId(ids.tmdbId)
    if (!imdb(ids.id)) return
    const found = await get('find/' + imdb(ids.id), { external_source: 'imdb_id' })
    return numericId(found?.[resource(type) + '_results']?.[0]?.id)
  }

  return {
    async check() {
      if (!(await get('authentication'))?.success)
        throw new Problem('TMDB credentials could not be verified.', 502)
      return true
    },
    async search(type, query) {
      if (!validType(type) || !text(query)) return []
      const data = await get('search/' + resource(type), { query, language })
      return items(data?.results)
        .slice(0, 20)
        .map((m) => tmdbCard(m, type))
        .filter((m) => m.tmdbId && m.name)
    },
    async title(type, ids) {
      const id = await resolve(type, ids)
      if (!id) return null
      const m = await get(resource(type) + '/' + id, {
        language,
        append_to_response: 'external_ids,credits,videos,alternative_titles,translations',
      })
      if (!m || numericId(m.id) !== id) return null
      const card = tmdbCard(m, type)
      if (!card.id || (ids.id && ids.id !== card.id)) return null
      const translations = items(m.translations?.translations)
      const english = translations.find((t) => t.iso_639_1 === 'en')?.data
      const trailers = items(m.videos?.results).filter(
        (t) => t.type === 'Trailer' && t.site === 'YouTube' && videoId(t.key),
      )
      const runtimeMinutes =
        minutes(m.runtime) ||
        items(m.episode_run_time).find(minutes) ||
        minutes(m.last_episode_to_air?.runtime)
      return {
        ...card,
        runtimeMinutes,
        runtime: runtimeMinutes ? runtimeMinutes + ' min' : '',
        genres: unique(items(m.genres).map((g) => g.name)),
        description: card.description || text(english?.overview),
        cast: unique(items(m.credits?.cast).map((c) => c.name)).slice(0, 20),
        director: unique(
          items(m.credits?.crew)
            .filter((c) => c.job === 'Director')
            .map((c) => c.name),
        ).join(', '),
        aliases: unique([
          card.originalName,
          ...items(m.alternative_titles?.titles || m.alternative_titles?.results).map((t) => t.title),
          ...translations.map((t) => t.data?.title || t.data?.name),
        ]).filter((name) => name !== card.name),
        trailer: videoId((trailers.find((t) => t.official) || trailers[0])?.key),
        seasons: seasons(items(m.seasons).map((s) => s.season_number)),
      }
    },
    async episodes(ids, season) {
      if (!validSeason(season)) return []
      const id = await resolve('series', ids)
      if (!id) return []
      const data = await get('tv/' + id + '/season/' + season, { language })
      if (data?.season_number != null && data.season_number !== season) return []
      return items(data?.episodes)
        .filter(
          (e) =>
            validEpisode(e.episode_number) &&
            (e.season_number ?? season) === season &&
            (!e.show_id || numericId(e.show_id) === id),
        )
        .map((e) => ({
          season,
          episode: e.episode_number,
          name: text(e.name),
          description: text(e.overview),
          released: date(e.air_date),
          thumbnail: tmdbImage(e.still_path, 300),
          runtimeMinutes: minutes(e.runtime),
          rating: rating(e.vote_average),
        }))
    },
  }
}

function tvdbImage(value) {
  return /^https:\/\/artworks\.thetvdb\.com\/[\w./-]+\.(jpg|jpeg|png|webp)$/i.test(text(value))
    ? text(value)
    : ''
}

function youtube(value) {
  if (!URL.canParse(value)) return ''
  const url = new URL(value)
  if (url.hostname === 'youtu.be') return videoId(url.pathname.slice(1))
  if (!/^(www\.)?youtube\.com$/.test(url.hostname)) return ''
  return videoId(url.searchParams.get('v') || url.pathname.match(/^\/embed\/([^/]+)/)?.[1])
}

function remoteIds(value) {
  const links = items(value)
  const tmdb = links.find((r) => /^(themoviedb(\.com|\.org)?|tmdb)$/i.test(r.sourceName))
  return { id: links.map((r) => imdb(r.id)).find(Boolean), tmdbId: numericId(tmdb?.id) }
}

const matches = (code, language) =>
  typeof code === 'string' && /^[a-z]{2,3}$/.test(code) && Intl.getCanonicalLocales(code)[0] === language

export function tvdbProvider({ language = 'en', tvdbKey, tvdbPin }, request = jsonRequest) {
  const base = 'https://api4.thetvdb.com/v4/'
  let session, expires
  async function login() {
    if (!tvdbKey) throw new Problem('Enter a TheTVDB API key.')
    const response = await send(request, 'TheTVDB', new URL(base + 'login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apikey: tvdbKey, pin: tvdbPin || undefined }),
    })
    const token = text(response?.data?.token)
    if (!token) throw new Problem('TheTVDB credentials could not be verified.', 502)
    return token
  }

  async function get(path, params = {}) {
    if (!session || Date.now() >= expires) {
      session = login()
      expires = Date.now() + 24 * 60 * 60 * 1000
    }
    const url = new URL(base + path)
    url.search = new URLSearchParams(params)
    const active = session
    try {
      const result = await send(request, 'TheTVDB', url, {
        headers: { Authorization: 'Bearer ' + (await active) },
      })
      if (result?.status === 'failure') throw new Problem('TheTVDB rejected the request.', 502)
      return result
    } catch (error) {
      if (session === active) session = null
      throw error
    }
  }

  async function resolve(type, ids) {
    if (!validType(type) || (ids.id && !imdb(ids.id))) return
    if (ids.tvdbId) return numericId(ids.tvdbId)
    if (!imdb(ids.id)) return
    const found = await get('search/remoteid/' + imdb(ids.id))
    return items(found?.data)
      .map((r) => numericId(r[type]?.id))
      .find(Boolean)
  }

  function localized(entries, field, lang = language) {
    return text(items(entries).find((t) => matches(t.language, lang) && t[field])?.[field])
  }

  async function translateSeason(path, code, season, episodes) {
    // Translated pages cover the whole series, so only merge into the requested season.
    const remaining = new Set(episodes.keys())
    for (let page = 0; page < 4 && remaining.size; page++) {
      const response = await get(path + '/' + code, { page }).catch(() => null)
      const data = response?.data
      for (const e of items(data?.episodes || data?.series?.episodes)) {
        if (e.seasonNumber !== season || !remaining.delete(e.number)) continue
        const row = episodes.get(e.number)
        row.name = text(e.name) || row.name
        row.description = text(e.overview) || row.description
      }
      if (!response?.links?.next) break
    }
  }

  return {
    async check() {
      const token = await login()
      session = Promise.resolve(token)
      expires = Date.now() + 24 * 60 * 60 * 1000
      return true
    },
    async search(type, query) {
      if (!validType(type) || !text(query)) return []
      const response = await get('search', { query, type, limit: 20 })
      return items(response?.data)
        .filter((r) => !r.type || r.type === type)
        .slice(0, 20)
        .map((r) => {
          const translation = (values) =>
            text(Object.entries(values || {}).find(([code]) => matches(code, language))?.[1])
          return {
            ...remoteIds(r.remote_ids),
            tvdbId: numericId(r.tvdb_id),
            type,
            name: translation(r.translations) || text(r.name),
            year: year(r.year || r.first_air_time),
            poster: tvdbImage(r.image_url),
            description: translation(r.overviews) || text(r.overview),
          }
        })
        .filter((m) => m.tvdbId && m.name)
    },
    async title(type, ids) {
      const tvdbId = await resolve(type, ids)
      if (!tvdbId) return null
      const path = (type === 'movie' ? 'movies/' : 'series/') + tvdbId + '/extended'
      const m = (await get(path, { meta: 'translations' }))?.data
      if (!m || numericId(m.id) !== tvdbId) return null
      const links = remoteIds(m.remoteIds)
      if (!links.id || (ids.id && ids.id !== links.id)) return null
      const names = items(m.translations?.nameTranslations)
      const overviews = m.translations?.overviewTranslations
      const name = localized(names, 'name') || text(m.name)
      const originalName = m.originalLanguage && names.find((n) => n.language === m.originalLanguage)?.name
      const released = date(m.firstAired || m.first_release?.date)
      const runtimeMinutes = minutes(m.runtime || m.averageRuntime)
      const people = (role) =>
        unique(
          items(m.characters)
            .filter((p) => p.peopleType === role)
            .map((p) => p.personName),
        )
      const background = items(m.artworks).find(
        (a) => a.width >= 1280 && a.width / a.height > 1.5 && a.width / a.height < 2 && tvdbImage(a.image),
      )
      return {
        ...links,
        tvdbId,
        type,
        name,
        originalName: text(originalName || m.name),
        year: year(m.year || released),
        released,
        runtimeMinutes,
        runtime: runtimeMinutes ? runtimeMinutes + ' min' : '',
        genres: unique(items(m.genres).map((g) => g.name)),
        description:
          localized(overviews, 'overview') || text(m.overview) || localized(overviews, 'overview', 'en'),
        cast: people('Actor').slice(0, 20),
        director: people('Director').join(', '),
        aliases: unique([
          m.name,
          ...items(m.aliases).map((a) => a.name),
          ...names.flatMap((n) => [n.name, ...items(n.aliases)]),
        ]).filter((alias) => alias !== name),
        poster: tvdbImage(m.image),
        background: tvdbImage(background?.image),
        trailer:
          items(m.trailers)
            .map((t) => youtube(t.url))
            .find(Boolean) || '',
        seasons: seasons(
          items(m.seasons)
            .filter(
              (s) =>
                !s.type ||
                (m.defaultSeasonType ? s.type.id === m.defaultSeasonType : s.type.type === 'official'),
            )
            .map((s) => s.number),
        ),
      }
    },
    async episodes(ids, season) {
      if (!validSeason(season)) return []
      const id = await resolve('series', ids)
      if (!id) return []
      const result = new Map()
      const path = 'series/' + id + '/episodes/default'
      let translation
      for (let page = 0; page < 4; page++) {
        const response = await get(path, { season, page })
        for (const e of items(response?.data?.episodes)) {
          if (
            !validEpisode(e.number) ||
            e.seasonNumber !== season ||
            (e.seriesId && numericId(e.seriesId) !== id)
          )
            continue
          translation ||= [...items(e.nameTranslations), ...items(e.overviewTranslations)].find(
            (code) => matches(code, language) && code.length === 3,
          )
          result.set(e.number, {
            season,
            episode: e.number,
            name: text(e.name),
            description: text(e.overview),
            released: date(e.aired),
            thumbnail: tvdbImage(e.image),
            runtimeMinutes: minutes(e.runtime),
          })
        }
        if (!response?.links?.next) break
      }
      if (translation) await translateSeason(path, translation, season, result)
      return [...result.values()].sort((a, b) => a.episode - b.episode)
    },
  }
}
