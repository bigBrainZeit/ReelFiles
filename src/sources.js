import { createHash, randomUUID } from 'node:crypto'
import { fetch } from 'undici'
import { cacheHint, infoHash, listedFiles } from './torrents.js'
import { contents, withFileInfo } from './fileInfo.js'
import { describe } from './metadata.js'
import { bytes, endpoint, jsonRequest, Problem } from './http.js'
import { criterionManifest, presets, rottenTomatoesManifest, starWarsManifest } from './presets.js'

const imdb = /^tt[0-9]{5,12}$/
const nativeId = /^(tmdb|tvdb):([1-9]\d{0,11})$/
const titleTypes = ['movie', 'series']
const mixedTypes = ['mixed', 'anime', 'Marvel', 'StarWars']
export const videoKey = /^(movie\/tt\d{5,12}|series\/tt\d{5,12}:\d{1,4}:\d{1,5})$/

function title(m, type) {
  return {
    id: m.id,
    type,
    name: m.name || m.id,
    year: m.releaseInfo || m.year,
    runtime: m.runtime,
    genres: m.genres,
    rating: m.imdbRating,
  }
}

function catalogList(c, name) {
  const mixed = mixedTypes.includes(c.type)
  if ((!mixed && !titleTypes.includes(c.type)) || typeof c.id !== 'string' || !c.id) return
  const extra = c.extra || []
  const required = [...(c.extraRequired || []), ...extra.filter((e) => e.isRequired).map((e) => e.name)]
  if (required.some((key) => key !== 'genre')) return
  const options = extra.find((e) => e.name === 'genre')?.options
  const genres = Array.isArray(options) ? [...new Set(options.filter((g) => typeof g === 'string' && g))] : []
  if (required.length && !genres.length) return
  return {
    id: c.id,
    type: mixed ? 'mixed' : c.type,
    ...(mixed && { resourceType: c.type }),
    name: String(c.name || name || c.id),
    paging: Boolean(extra.some((e) => e.name === 'skip') || c.extraSupported?.includes('skip')),
    ...(genres.length && { genres, genreRequired: !!required.length }),
  }
}

export async function connectSource({ kind, address, key, label, preset }) {
  const selected = presets.find((p) => p.name === preset)
  if (preset && !selected) throw new Problem('Unknown Quick Add source.')
  const url = endpoint(
    String(selected?.address ?? address)
      .trim()
      .replace(/^stremio:\/\//, 'https://'),
  )
  const id = randomUUID()
  if (!selected && kind === 'prowlarr') {
    if (!key?.trim() || url.search)
      throw new Problem('Enter the Prowlarr base address and API key separately.')
    const base = url.href.replace(/\/+$/, '')
    await jsonRequest(base + '/api/v1/system/status', { headers: { 'X-Api-Key': key.trim() } })
    return { kind, id, label: label?.trim() || 'Prowlarr', address: base, key: key.trim(), enabled: true }
  }
  if (!url.pathname.endsWith('/manifest.json'))
    throw new Problem('Paste the complete add-on URL ending in /manifest.json.')
  const manifest = await jsonRequest(url)
  if (manifest.behaviorHints?.configurationRequired)
    throw new Problem('Configure this add-on first, then paste its install link.')
  const resource = manifest.resources?.find((r) => (r.name || r) === 'stream')
  const types = resource?.types ?? manifest.types ?? titleTypes
  const streamTypes = resource ? titleTypes.filter((type) => types.includes(type)) : []
  const catalogs = (manifest.catalogs || []).map((c) => catalogList(c, manifest.name)).filter(Boolean)
  if (!streamTypes.length && !catalogs.length)
    throw new Problem('This add-on has no movie or series streams or browsable catalogs.')
  if (
    selected &&
    ((selected.group !== 'Catalogs' && !streamTypes.length) ||
      (selected.group !== 'Indexers' && !catalogs.length))
  )
    throw new Problem('This provider no longer advertises the expected content.')
  return {
    kind: streamTypes.length ? 'addon' : 'catalog',
    streamTypes,
    catalogs,
    hasMeta: manifest.resources?.some((r) => (r.name || r) === 'meta'),
    id,
    label: selected?.name || label?.trim() || manifest.name || url.hostname,
    address: url.href,
    enabled: true,
  }
}

function resourceURL(source, path) {
  const url = new URL(source.address)
  url.pathname = url.pathname.replace(/manifest\.json$/, () => path + '.json')
  return url
}

function imdbId(m) {
  return [m?.id, m?.imdb_id, m?.imdbId].find((id) => typeof id === 'string' && imdb.test(id))
}

export async function catalogTitle(source, type, titleId, metadata) {
  if (
    !source?.enabled ||
    !source.catalogs?.length ||
    !titleTypes.includes(type) ||
    typeof titleId !== 'string' ||
    !nativeId.test(titleId)
  )
    throw new Problem('Invalid catalog title.')
  const [provider, number] = titleId.split(':')
  const connected = metadata.state()[provider]
  if (source.hasMeta && provider === 'tmdb') {
    try {
      const { meta } = await jsonRequest(resourceURL(source, 'meta/' + type + '/' + titleId))
      const id = imdbId(meta)
      if (id && meta.id === titleId && (!meta.type || meta.type === type)) return { id }
    } catch (error) {
      if (!connected) throw error
    }
  }
  if (connected) {
    const { id } = await metadata.title({ type, [provider + 'Id']: number })
    return { id }
  }
  throw new Problem('This catalog did not supply an IMDb link for this title.')
}

async function starWarsTitles(id) {
  if (!/^sw-[a-z]+(?:-[a-z]+)*$/.test(id)) throw new Problem('Unknown Star Wars list.')
  const name = id.slice(3).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())
  const url = new URL('../Data/' + name + 'Data.js', starWarsManifest)
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Problem('Star Wars list returned HTTP ' + response.status, 502)
  }
  const text = (await bytes(response, 2 * 1024 * 1024)).toString()
  const data = /^module\.exports = (\[.*\]);\s*$/s.exec(text)
  if (!data) throw new Problem('Invalid Star Wars list.', 502)
  return JSON.parse(data[1]).map(({ imdbId, type, title, releaseYear, genres }) => ({
    id: imdbId,
    type,
    name: title,
    year: releaseYear,
    genres: genres?.map((genre) => genre.name),
  }))
}

export async function catalog(source, index, skip = 0, genre = '', metadata) {
  const list = source?.catalogs?.[index]
  if (!source?.enabled || !Number.isInteger(index) || !list) throw new Problem('Choose an enabled catalog.')
  if (!Number.isSafeInteger(skip) || skip < 0 || (skip && !list.paging))
    throw new Problem('Invalid catalog offset.')
  if (typeof genre !== 'string' || (genre ? !list.genres?.includes(genre) : list.genreRequired))
    throw new Problem('Choose a filter from this catalog.')
  const params = []
  if (genre) params.push('genre=' + encodeURIComponent(genre))
  if (skip) params.push('skip=' + skip)
  const path =
    'catalog/' +
    (list.resourceType || list.type) +
    '/' +
    encodeURIComponent(list.id) +
    (params.length ? '/' + params.join('&') : '')
  const metas =
    source.address === starWarsManifest
      ? await starWarsTitles(list.id)
      : (await jsonRequest(resourceURL(source, path))).metas
  if (!Array.isArray(metas)) throw new Problem('This catalog did not return a title list.')
  if (
    source.address === rottenTomatoesManifest &&
    list.id === 'rtfresh_movie' &&
    !skip &&
    !genre &&
    !metas.length &&
    list.genres?.length
  ) {
    const first = list.genres[0]
    return { ...(await catalog(source, index, 0, first, metadata)), genre: first }
  }
  const items = []
  for (const m of metas) {
    const type = m?.type || list.type
    if (!titleTypes.includes(type) || (list.type !== 'mixed' && type !== list.type)) continue
    const id = imdbId(m)
    if (id) items.push({ ...title(m, type), id })
    else if (typeof m?.id === 'string' && nativeId.test(m.id)) {
      const provider = m.id.split(':')[0]
      if (!metadata[provider] && !(source.hasMeta && provider === 'tmdb')) continue
      const item = title(m, type)
      if (/^https:\/\/image\.tmdb\.org\/t\/p\/(?:w\d+|original)\/[\w-]+\.(?:png|jpg|webp)$/.test(m.poster))
        item.poster = m.poster
      items.push(item)
    }
  }
  const fullPage = source.address === criterionManifest ? metas.length === 100 : metas.length > 0
  return { items, nextSkip: list.paging && fullPage ? skip + metas.length : null }
}

export function magnetFor(value) {
  const hash = String(value || '').trim()
  if (/^([a-f0-9]{40}|[a-z2-7]{32})$/i.test(hash)) return 'magnet:?xt=urn:btih:' + hash
  if (/^magnet:\?/i.test(hash) && /[?&]xt=urn:btih:([a-f0-9]{40}|[a-z2-7]{32})(&|$)/i.test(hash)) return hash
}

const skcz = presets.find((p) => p.name === 'SK/CZ Torrents')

function addonFileInfo(raw, source, files) {
  const row = describe(raw, source.label)
  // SK/CZ reports the entire torrent in videoSize and rounded MiB in files[].length.
  if (
    source.address === skcz?.address &&
    files.length > 1 &&
    files.length === raw.files?.length &&
    row.exactBytes > 0 &&
    raw.files.every((f) => Number.isFinite(f.length) && f.length >= 0) &&
    raw.files.some((f) => !Number.isInteger(f.length))
  ) {
    const sizes = raw.files.map((f) => Math.round(f.length * 1024 ** 2))
    const total = sizes.reduce((a, b) => a + b, 0)
    if (Math.abs(total - row.exactBytes) <= row.exactBytes * 0.01) {
      files.forEach((f, i) => {
        f.bytes = 0
        f.estimatedBytes = sizes[i]
      })
      const matches = files.filter((f) => f.file === row.file)
      row.folderBytes = row.exactBytes
      row.exactBytes = undefined
      row.bytes = matches.length === 1 ? matches[0].estimatedBytes : undefined
    }
  }
  return withFileInfo(row, files, 'Add-on media info')
}

export function entry(raw, source, video) {
  const h = raw.behaviorHints || {}
  const stream = raw.clientResolve?.stream?.raw || {}
  const url = /^https?:\/\//i.test(raw.url) ? raw.url : undefined
  const displayedHash = String(raw.description || raw.title || '').match(
    /^Info hash:[ \t]*([a-f0-9]{40}|[a-z2-7]{32})[ \t]*$/im,
  )?.[1]
  const hashOnly =
    magnetFor(raw.infoHash) ||
    magnetFor(h.infoHash) ||
    magnetFor(raw.clientResolve?.infoHash) ||
    magnetFor(stream.infoHash) ||
    magnetFor(displayedHash)
  const supplied = [raw.clientResolve, raw, h, stream]
    .flatMap((data) => [data?.magnetUri, data?.magnetUrl, data?.magnet])
    .concat(raw.url, raw.downloadUrl)
    .map(magnetFor)
    .find((uri) => uri && (!hashOnly || infoHash(uri) === infoHash(hashOnly)))
  const magnet = supplied || hashOnly
  const origin = new URL(source.address).origin
  const grab = [raw.magnetUrl, raw.downloadUrl].find((u) => {
    try {
      return source.kind === 'prowlarr' && raw.protocol !== 'usenet' && endpoint(u).origin === origin
    } catch {
      return false
    }
  })
  const files = listedFiles(raw.files || h.files || stream.files)
  const direct = !magnet && !grab && url && URL.parse(url)
  const data = {
    ...addonFileInfo(raw, source, files),
    hash: infoHash(magnet),
    sourceRef: createHash('sha256').update(source.address).digest('hex'),
    rdCached: cacheHint(raw),
    hasFiles: !!files.length,
    contents: contents(files),
    canGrab: !!grab,
    id: randomUUID(),
    playable: !!url,
    linkHost:
      direct?.protocol === 'https:' && !direct.username && !direct.password && !direct.port && !direct.hash
        ? direct.hostname
        : undefined,
    addable: !!(magnet || grab),
    video,
    category: raw.categories?.map((c) => c.name).join(', '),
    protocol: raw.protocol,
  }
  const videoHash =
    typeof h.videoHash === 'string' && /^[a-f\d]{16}$/i.test(h.videoHash)
      ? h.videoHash.toLowerCase()
      : undefined
  return { data, url, magnet, grab, files, origin, sourceId: source.id, videoHash }
}

export async function search(source, video, query) {
  let items
  if (source.kind === 'prowlarr') {
    const url = new URL(source.address + '/api/v1/search')
    url.searchParams.set('query', query)
    url.searchParams.set('type', 'search')
    items = await jsonRequest(url, {
      headers: { 'X-Api-Key': source.key },
      signal: AbortSignal.timeout(60000),
    })
  } else {
    if (!videoKey.test(video)) throw new Problem('Select a movie or episode first.')
    if (source.kind === 'catalog' || !source.streamTypes.includes(video.split('/')[0]))
      throw new Problem('This source does not supply files for that title type.')
    items = (await jsonRequest(resourceURL(source, 'stream/' + video))).streams
  }
  if (!Array.isArray(items)) throw new Problem('Unrecognized service response.')
  return items.filter((x) => x && typeof x === 'object').map((x) => entry(x, source, video))
}

export async function getTorrent(entry, source) {
  if (entry.magnet && (!entry.grab || /[?&]tr=/i.test(entry.magnet) || entry.grabbed)) return entry.magnet
  if (!entry.grab || !source || endpoint(entry.grab).origin !== endpoint(source.address).origin)
    throw new Problem('No torrent or magnet is available for this result.')
  const res = await fetch(entry.grab, {
    headers: { 'X-Api-Key': source.key },
    signal: AbortSignal.timeout(20000),
    redirect: 'manual',
  })
  if (!res.ok) {
    await res.body?.cancel()
    const uri = magnetFor(res.headers.get('location'))
    if (uri) return checkedMagnet(entry, uri)
    throw new Problem('Prowlarr did not return a torrent or magnet.')
  }
  const file = await bytes(res, 8 * 1024 * 1024)
  if (file[0] === 100 && file.includes('4:info')) return file
  const uri = magnetFor(file.toString().trim())
  if (uri) return checkedMagnet(entry, uri)
  throw new Problem('The result is not a torrent.')
}

function checkedMagnet(entry, uri) {
  if (entry.data.hash && infoHash(uri) !== entry.data.hash)
    throw new Problem('The returned magnet did not match this result.')
  return uri
}
