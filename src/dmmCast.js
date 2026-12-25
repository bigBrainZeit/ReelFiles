import { fileVideo, torrentFiles } from './debrid.js'
import { isVideo } from './fileInfo.js'
import { bytes, Problem } from './http.js'
import { infoHash } from './torrents.js'

const unconfirmed = 'DMM did not confirm this cast. Check your casts in DMM before retrying.'

export async function castFile(account, item, { video, confirm }, request = fetch) {
  const row = item.data
  if (confirm !== true || !video) throw new Problem('Confirm the title and file to cast through DMM.')
  if (
    item.sourceId !== 'rd' ||
    !item.link ||
    !row.selected ||
    !isVideo(row.file) ||
    !row.hash ||
    !Number.isSafeInteger(row.fileId) ||
    row.fileId <= 0
  )
    throw new Problem('Choose a downloaded Real-Debrid torrent video.')

  const [type, key] = video.split('/')
  const [imdb, , episode] = key.split(':')
  const inferred = fileVideo(video, row.file, 1)
  if (type === 'series' && (!Number(episode) || (inferred && inferred !== video)))
    throw new Problem(
      'Choose the episode that matches this filename. DMM reads episode numbers from the file.',
    )

  const info = await account.info(item.transferId)
  const files = torrentFiles(info).filter((file) => file.fileId === row.fileId)
  if (
    info.id !== item.transferId ||
    infoHash(info.hash) !== row.hash ||
    files.length !== 1 ||
    !files[0].link ||
    files[0].file !== row.file ||
    (row.bytes > 0 && files[0].bytes !== row.bytes)
  )
    throw new Problem('The transfer or selected file changed. Refresh your library before casting.')

  const url = new URL('https://debridmediamanager.com/api/stremio/cast/' + imdb)
  url.search = new URLSearchParams({
    hash: row.hash,
    fileId: row.fileId,
    mediaType: type === 'series' ? 'tv' : 'movie',
  })
  let result
  try {
    const response = await request(url, {
      headers: { Authorization: 'Bearer ' + account.token },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(60000),
    })
    if (!response.ok) {
      await response.body?.cancel()
      if ([401, 403].includes(response.status))
        throw new Problem('DMM denied access. Check your Real-Debrid connection and DMM account.', 502)
      if ([429, 503].includes(response.status))
        throw new Problem('DMM is busy. Check your casts before trying again later.', 502)
      if (response.status === 451)
        throw new Problem('Real-Debrid refused this release. Choose a different torrent.', 502)
      if (response.status === 422)
        throw new Problem('DMM could not identify this file. Check the title and episode.', 502)
      throw new Problem(unconfirmed, 502)
    }
    result = JSON.parse(await bytes(response, 65536))
  } catch (error) {
    if (error instanceof Problem && error.status === 502) throw error
    throw new Problem(unconfirmed, 502)
  }
  if (result?.status !== 'success') throw new Problem(unconfirmed, 502)
  if (result.redirectUrl !== 'stremio:///detail/' + type + '/' + imdb + '/' + key)
    throw new Problem(
      'DMM did not confirm the requested destination. Check your casts in DMM before retrying.',
      502,
    )
  return { video }
}
