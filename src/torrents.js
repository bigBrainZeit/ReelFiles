import { stremThruInfo } from './metadata.js'
import magnet from 'magnet-uri'
import parseTorrent from 'parse-torrent'
import { fetch } from 'undici'
import { bytes, endpoint, jsonRequest, Problem } from './http.js'

export function infoHash(value) {
  const text = String(value || '').trim()
  const hash = /^magnet:\?/i.test(text) ? text.match(/[?&]xt=urn:btih:([^&]+)(?:&|$)/i)?.[1] : text
  if (/^[a-f0-9]{40}$/i.test(hash)) return hash.toLowerCase()
  if (/^[a-z2-7]{32}$/i.test(hash)) return magnet('magnet:?xt=urn:btih:' + hash.toUpperCase()).infoHash
}

export function cacheHint(raw) {
  const hints = raw.behaviorHints || {}
  const resolve = raw.clientResolve
  if (/^(?:real-?debrid|rd)$/i.test(resolve?.service) && typeof resolve.isCached === 'boolean')
    return resolve.isCached
  const service = raw.service || hints.service
  const label = String(raw.name || '')
  const line = String(raw.description || raw.title || '').match(
    /^Debrid cache:\s*(?:real-?debrid|rd)[ \t]+(cached|uncached)[ \t]*$/im,
  )
  if (line) return line[1].toLowerCase() === 'cached'
  if (/^(?:real-?debrid|rd)$/i.test(service?.id || service) || /\b(?:RD|Real-?Debrid)\b/i.test(label)) {
    const cached = service?.cached ?? hints.cached ?? raw.cached
    if (typeof cached === 'boolean') return cached
  }
  if (/\b(?:RD|Real-?Debrid)(?:\+|[ \t]*⚡)|⚡[ \t]*RD\b/i.test(label)) return true
  if (/\b(?:RD|Real-?Debrid)[ \t]+(?:download|uncached)\b/i.test(label)) return false
  return null
}

export function listedFiles(files) {
  if (!Array.isArray(files)) return []
  return files.flatMap((f) => {
    const file = f?.path || f?.name
    const size = f?.length ?? f?.size ?? f?.bytes
    const media = stremThruInfo(f?.media_info)
    return typeof file === 'string' && file
      ? [{ file, bytes: Number.isSafeInteger(size) ? size : 0, ...(media && { media }) }]
      : []
  })
}

export async function readTorrent(buffer, expected) {
  let parsed
  try {
    parsed = await parseTorrent(buffer)
  } catch {
    throw new Problem('The service did not supply valid torrent metadata.')
  }
  if (!parsed.infoHash || (expected && expected !== parsed.infoHash))
    throw new Problem('The torrent hash did not match this result.')
  return { hash: parsed.infoHash, files: listedFiles(parsed.files) }
}

export async function publicPreview(hash) {
  if (!/^[a-f0-9]{40}$/.test(hash)) throw new Problem('No hash for this result.')
  const response = await fetch('https://itorrents.net/torrent/' + hash.toUpperCase() + '.torrent', {
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Problem('No torrent metadata available from iTorrents for this hash.')
  }
  return readTorrent(await bytes(response, 8 * 1024 * 1024), hash)
}

function proxyRequest(proxy, path) {
  return jsonRequest(proxy.address + '/v0/store/' + path, {
    headers: {
      'X-StremThru-Store-Name': 'realdebrid',
      'X-StremThru-Authorization': 'Basic ' + Buffer.from(proxy.login).toString('base64'),
    },
  })
}

export async function connectChecker({ address, username, password }) {
  const url = endpoint(address)
  if (
    url.search ||
    !username?.trim() ||
    username.includes(':') ||
    !password ||
    (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
    throw new Problem('Enter an HTTPS or loopback StremThru base URL and proxy login.')
  const proxy = { address: url.href.replace(/\/+$/, ''), login: username.trim() + ':' + password }
  const response = await proxyRequest(proxy, 'user')
  if (!response?.data?.id) throw new Problem('Check your StremThru Real-Debrid store configuration.')
  return proxy
}

export async function checkCache(proxy, hashes) {
  if (!proxy) throw new Problem('Connect StremThru under Sources to check hashes.')
  const results = {}
  for (let i = 0; i < hashes.length; i += 100) {
    const chunk = hashes.slice(i, i + 100)
    const result = await proxyRequest(proxy, 'torz/check?hash=' + chunk.join(','))
    if (!Array.isArray(result?.data?.items)) throw new Problem('Invalid StremThru response.')
    for (const item of result.data.items) {
      const hash = infoHash(item.hash)
      if (hash && chunk.includes(hash))
        results[hash] = {
          cached: item.status === 'cached' || item.status === 'downloaded' ? true : null,
          files: listedFiles(item.files),
        }
    }
  }
  return results
}
