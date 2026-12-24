const base = 'https://v3-cinemeta.strem.io'
const text = (value) => (typeof value === 'string' ? value.trim() : '')
const list = (value) => (Array.isArray(value) ? value : [])
const strings = (value) => list(value).map(text).filter(Boolean)
const numberId = (value) => (/^[1-9]\d{0,11}$/.test(value) ? String(value) : undefined)
const date = (value) => text(value).match(/^\d{4}-\d\d-\d\d/)?.[0]
const image = (url) =>
  /^https:\/\/(images|episodes|live)\.metahub\.space\//.test(text(url)) ? url : undefined
const rating = (value) => (+value > 0 && +value <= 10 ? String(value) : '')
function minutes(runtime) {
  if (Number.isInteger(runtime) && runtime > 0) return runtime
  const match = text(runtime).match(/^(?:(\d+)\s*h\s*)?(?:(\d+)\s*m(?:in)?)?$/i)
  return (match && Number(match[1] || 0) * 60 + Number(match[2] || 0)) || undefined
}

function card(m, type) {
  return {
    id: m.id,
    type,
    name: text(m.name) || m.id,
    year: text(m.releaseInfo) || String(m.year || '').match(/^\d{4}/)?.[0],
    runtime: text(m.runtime),
    runtimeMinutes: minutes(m.runtime),
    genres: strings(m.genres),
    rating: rating(m.imdbRating),
    ratingSource: 'IMDb',
    poster: image(m.poster),
  }
}

export function cinemetaProvider(request) {
  return {
    async search(type, query) {
      const data = await request(
        base + '/catalog/' + type + '/top/search=' + encodeURIComponent(query) + '.json',
      )
      return list(data?.metas)
        .filter((m) => /^tt\d{5,12}$/.test(m?.id) && (!m.type || m.type === type))
        .map((m) => card(m, type))
    },
    async title(type, { id }) {
      const { meta: m } = await request(base + '/meta/' + type + '/' + id + '.json')
      if (m?.id !== id || (m.type && m.type !== type)) return null
      const episodes = list(m.videos)
        .map((v) => ({
          season: v.season,
          episode: v.episode ?? v.number,
          name: text(v.name || v.title),
          description: text(v.description || v.overview),
          released: date(v.released || v.firstAired),
          thumbnail: image(v.thumbnail),
          runtimeMinutes: minutes(v.runtime),
          rating: rating(v.rating),
        }))
        .filter(
          (v) => Number.isInteger(v.season) && v.season >= 0 && Number.isInteger(v.episode) && v.episode > 0,
        )
      return {
        ...card(m, type),
        tmdbId: numberId(m.moviedb_id),
        tvdbId: numberId(m.tvdb_id),
        background: image(m.background),
        released: date(m.released),
        description: text(m.description),
        director: strings(m.director).join(', ') || text(m.director),
        cast: strings(m.cast).slice(0, 20),
        trailer: list(m.trailers).find((t) => t?.type === 'Trailer' && /^[\w-]{11}$/.test(t.source))?.source,
        originalName: text(m.originalTitle || m.original_name),
        aliases: strings(m.aliases),
        seasons: [...new Set(episodes.map((v) => v.season))].sort((a, b) => a - b),
        episodes,
      }
    },
  }
}
