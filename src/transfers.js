import { randomUUID } from 'node:crypto'
import { Problem } from './http.js'
import { describe } from './metadata.js'
import { magnetFor } from './sources.js'
import { infoHash } from './torrents.js'
import { fileVideo, transfer, torrentFiles } from './debrid.js'

const torrentId = /^[a-zA-Z0-9_-]+$/

export function createTransfers({ rd, get, keep, torrentInput }) {
  const videos = new Map()
  let matchCache
  return {
    reset(id) {
      matchCache = null
      if (id) videos.delete(id)
      else videos.clear()
    },
    async library() {
      return (await rd().all()).map(transfer)
    },
    async matches(body) {
      if (body.refresh || !matchCache || matchCache.expires < Date.now()) {
        matchCache = { expires: Date.now() + 120000, request: rd().matches() }
      }
      const current = matchCache
      try {
        const result = await current.request
        if (current !== matchCache) throw new Problem('The library changed. Refresh the list.')
        return result
      } catch (e) {
        if (matchCache === current) matchCache = null
        throw e
      }
    },

    async liveTest(body) {
      const item = get(body.id)
      const account = rd()
      if (
        !account.token ||
        !item.data.addable ||
        !item.data.hash ||
        item.sourceId === 'rd' ||
        body.confirm !== true ||
        body.hash !== item.data.hash ||
        body.ids !== undefined
      )
        throw new Problem('Confirm one search result with a known torrent hash and a connected account.')
      matchCache = null
      return account.testTorrent(item.data.hash)
    },

    async addSeparate(body) {
      const original = get(body.id)
      const row = original.data
      if (original.sourceId !== 'rd' || !row.hash || row.selected || body.confirm !== true)
        throw new Problem('Confirm an unselected file in a completed transfer.')
      const account = rd()
      const current = await account.info(row.transferId)
      if (
        current.id !== row.transferId ||
        infoHash(current.hash) !== row.hash ||
        current.status !== 'downloaded' ||
        !current.files.some((f) => f.id === row.fileId && f.path === row.file && !f.selected)
      )
        throw new Problem('The original transfer changed. Refresh its files.')
      const item = body.source ? get(body.source) : null
      if (item && item.data.hash !== row.hash) throw new Problem('This result does not match the transfer.')
      const file = item ? await torrentInput(item) : 'magnet:?xt=urn:btih:' + row.hash
      const { id } = await account.add(file)
      matchCache = null
      if (!id || id === current.id)
        throw new Problem(
          'Real-Debrid did not create a separate transfer. The original was kept. Try a different source.',
        )
      const context = videos.get(current.id) || item?.data.video
      if (context) videos.set(id, context)
      return { id }
    },

    async saveLink(body) {
      const item = get(body.id)
      const account = rd()
      const host = item.data.linkHost
      if (!account.token || body.confirm !== true || !host)
        throw new Problem('Connect Real-Debrid and confirm sharing a direct link.')
      await account.saveLink(item.url)
      return { saved: true }
    },

    async add(body) {
      const item = get(body.id)
      const account = rd()
      if (!account.token) throw new Problem('Connect Real-Debrid first.')
      const manual = typeof body.magnet === 'string' && magnetFor(body.magnet)
      if (
        body.magnet !== undefined &&
        (!manual || !infoHash(manual) || body.confirm !== true || item.data.addable || item.data.transferId)
      )
        throw new Problem('Confirm a valid magnet link or torrent hash for a result without a torrent.')
      const manualHash = manual ? infoHash(manual) : undefined
      if (item.transferId && item.manualHash === manualHash) return { id: item.transferId }
      if (item.adding) throw new Problem('Already adding this file.')
      item.adding = true
      try {
        const file = manual || (await torrentInput(item))
        if (account.token !== rd().token) throw new Problem('Account changed. Try again.')
        const { id } = await account.add(file)
        if (account.token !== rd().token)
          throw new Problem('Account changed. Check the original account for this transfer.')
        matchCache = null
        item.transferId = id
        item.manualHash = manualHash
        if (!manual && item.data.video) videos.set(id, item.data.video)
        return { id }
      } finally {
        item.adding = false
      }
    },

    async remove(body) {
      if (typeof body.id !== 'string' || !torrentId.test(body.id) || body.confirm !== true)
        throw new Problem('Confirm the transfer to remove.')
      await rd().remove(body.id)
    },

    async torrent(body, video) {
      if (!torrentId.test(body.id)) throw new Problem('Invalid torrent ID.')
      const info = await rd().info(body.id)
      const files = torrentFiles(info).map(({ fileId, file, bytes, selected, link }) => {
        const data = {
          ...describe({ filename: file, size: bytes }, 'Real-Debrid'),
          fileId,
          transferId: info.id,
          hash: infoHash(info.hash),
          selected,
          playable: !!link,
          id: randomUUID(),
          video: fileVideo(
            videos.get(body.id) || (body.hash && infoHash(info.hash) === body.hash ? video : ''),
            file,
            info.files.length,
          ),
        }
        return keep({ data, sourceId: 'rd', transferId: info.id, link })
      })
      return { ...transfer(info), files }
    },

    async select(body) {
      if (!torrentId.test(body.id)) throw new Problem('Invalid torrent ID.')
      let expected
      if (body.entries !== undefined) {
        if (body.confirm !== true || !Array.isArray(body.entries) || !body.hash)
          throw new Problem('Confirm the selected folder files.')
        expected = body.entries.map((id) => get(id).data)
        if (expected.some((row) => row.transferId !== body.id || row.hash !== body.hash))
          throw new Problem('The selected files belong to a different transfer.')
      }
      await rd().select(body.id, expected ? expected.map((f) => f.fileId) : body.ids, expected)
      matchCache = null
      return {}
    },
  }
}
