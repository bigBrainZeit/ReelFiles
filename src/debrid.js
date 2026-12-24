import { setTimeout as delay } from 'node:timers/promises'
import { infoHash, listedFiles } from './torrents.js'
import { jsonRequest, Problem, reason } from './http.js'

export class Debrid {
  constructor(token, base = 'https://api.real-debrid.com/rest/1.0') {
    this.token = token
    this.base = base
  }
  async request(path, form, method = form ? 'POST' : 'GET', expectedStatus) {
    if (!this.token) throw new Problem('Connect Real-Debrid under Sources first.')
    const headers = { Authorization: 'Bearer ' + this.token }
    if (Buffer.isBuffer(form)) return jsonRequest(this.base + path, { method: 'PUT', body: form, headers })
    return jsonRequest(
      this.base + path,
      {
        headers,
        method,
        ...(form ? { body: new URLSearchParams(form) } : {}),
      },
      expectedStatus,
    )
  }
  async check() {
    await this.request('/user')
  }
  list(page) {
    return this.request('/torrents?limit=100&page=' + page)
  }
  remove(id) {
    return this.request('/torrents/delete/' + id, undefined, 'DELETE', 204)
  }
  async all(knownIds) {
    const rows = []
    const seen = knownIds || new Set()
    for (let page = 1; ; page++) {
      const list = (await this.list(page)) || []
      if (!Array.isArray(list)) throw new Problem('Could not verify the Real-Debrid library.')
      if (list.length && seen.has(list[0].id))
        throw new Problem('Real-Debrid repeated a library page. Refresh and retry.')
      for (const t of list) {
        seen.add(t.id)
        const hash = infoHash(t.hash)
        if (knownIds && (!hash || typeof t.id !== 'string' || !t.id))
          throw new Problem('A library transfer is missing its ID or hash. Live test skipped.')
        rows.push(t)
      }
      if (list.length < 100) return rows
    }
  }
  async matches(knownIds) {
    const matches = {}
    for (const t of await this.all(knownIds)) {
      const hash = infoHash(t.hash)
      if (hash && (!matches[hash] || t.status === 'downloaded'))
        matches[hash] = { id: t.id, status: t.status }
    }
    return matches
  }
  async testTorrent(hash) {
    if (!/^[a-f0-9]{40}$/.test(hash)) throw new Problem('Resolve the torrent hash first.')
    const before = new Set()
    const matches = await this.matches(before)
    if (matches[hash]) return { existing: matches[hash] }
    let id
    try {
      const added = await this.request(
        '/torrents/addMagnet',
        { magnet: 'magnet:?xt=urn:btih:' + hash },
        'POST',
        201,
      )
      id = added?.id
    } catch (error) {
      throw new Problem(
        'Creation was not confirmed. Check your Real-Debrid library before retrying. ' + reason(error),
      )
    }
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(id) || before.has(id))
      throw new Problem(
        'Real-Debrid did not return a new transfer ID. Nothing was removed. Check your library.',
      )
    let verified = false
    const read = async () => {
      const info = await this.info(id)
      verified = info?.id === id && infoHash(info.hash) === hash
      if (!verified) throw new Problem('Real-Debrid returned a different transfer or hash.')
      return info
    }
    try {
      let info = await read()
      for (let i = 0; i < 3 && info.status === 'magnet_conversion'; i++) {
        await delay(800)
        info = await read()
      }
      if (info.status === 'waiting_files_selection' && info.files?.length) {
        await this.request('/torrents/selectFiles/' + id, { files: 'all' })
        info = await read()
        if (info.status === 'waiting_files_selection') {
          await delay(600)
          info = await read()
        }
      }
      return {
        ready: info.status === 'downloaded' && info.progress === 100,
        status: String(info.status || 'unknown'),
        files: listedFiles(info.files),
        checkedAt: Date.now(),
      }
    } catch (error) {
      if (!verified)
        throw new Problem(
          'Could not verify test transfer ' +
            id +
            '. Nothing was deleted. Review it in your Real-Debrid library. ' +
            reason(error),
        )
      throw new Problem('Live test was inconclusive. The temporary transfer was removed. ' + reason(error))
    } finally {
      if (verified) {
        try {
          await this.remove(id)
        } catch {
          throw new Problem(
            'Cleanup could not be confirmed. Check transfer ' +
              id +
              ' in your Real-Debrid library now. It may still be downloading.',
          )
        }
      }
    }
  }
  info(id) {
    return this.request('/torrents/info/' + id)
  }
  add(file) {
    return Buffer.isBuffer(file)
      ? this.request('/torrents/addTorrent', file)
      : this.request('/torrents/addMagnet', { magnet: file })
  }
  async select(id, ids, expected) {
    const info = await this.info(id)
    const available = new Map(info.files?.map((f) => [f.id, f]))
    if (
      info.status !== 'waiting_files_selection' ||
      !Array.isArray(ids) ||
      !ids.length ||
      new Set(ids).size !== ids.length ||
      !ids.every((n) => available.has(n)) ||
      expected?.some((row) => {
        const file = available.get(row.fileId)
        return (
          info.id !== id ||
          infoHash(info.hash) !== row.hash ||
          file.path !== row.file ||
          (row.bytes > 0 && file.bytes !== row.bytes)
        )
      })
    )
      throw new Problem('Refresh and select files available in this torrent.')
    await this.request('/torrents/selectFiles/' + id, { files: ids.join(',') })
  }
  async saveLink(link) {
    const host = new URL(link).hostname
    const domains = await this.request('/hosts/domains')
    if (!Array.isArray(domains) || !domains.some((domain) => host === domain || host.endsWith('.' + domain)))
      throw new Problem('Real-Debrid does not list this host. Try a magnet link or torrent hash instead.')
    const result = await this.request('/unrestrict/link', { link })
    const links = Array.isArray(result) ? result : [result]
    if (!links.some((item) => item?.download)) throw new Problem('Real-Debrid did not return a download.')
  }
  async unlock(link) {
    const result = await this.request('/unrestrict/link', { link })
    if (!result.download) throw new Problem('Real-Debrid did not return a playable link.')
    return result.download
  }
}

export function transfer(t) {
  return {
    id: t.id,
    hash: infoHash(t.hash),
    name: t.filename,
    status: t.status,
    progress: t.progress,
    bytes: t.bytes,
  }
}

export function torrentFiles(info) {
  if (!info.files) return []
  const selected = info.files.filter((f) => f.selected)
  const valid = info.status === 'downloaded' && selected.length === info.links?.length
  let index = 0
  return info.files.map((f) => ({
    fileId: f.id,
    file: f.path,
    bytes: f.bytes,
    selected: !!f.selected,
    link: valid && f.selected ? info.links[index++] : null,
  }))
}

export function fileVideo(video, file, count) {
  if (!video) return ''
  if (video.startsWith('movie/')) return count === 1 ? video : ''
  const base = video.split(':')[0]
  const name = file.split(/[\\/]/).at(-1)
  const match = /(?:^|[^a-z0-9])s(\d{1,4})[ ._-]*e(\d{1,5})(?![a-z0-9]|[ ._-]*e\d|[-+]\d)/i.exec(name)
  if (!match || !+match[2] || (name.match(/s\d+[ ._-]*e\d+/gi) || []).length !== 1) return ''
  return base + ':' + Number(match[1]) + ':' + Number(match[2])
}
