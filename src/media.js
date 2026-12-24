import { makeZip } from 'client-zip'
import mediaInfoFactory from 'mediainfo.js'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { bytes, mediaRequest, Problem } from './http.js'
import { inspected } from './metadata.js'

export async function inspect(url, origin) {
  const size = 256 * 1024
  const signal = AbortSignal.timeout(30000)
  let total = 0,
    remaining = 16 * 1024 * 1024,
    address = url
  const read = async (length, offset) => {
    if (length > remaining) throw new Problem('Inspection stopped at 16 MiB. Tracks remain unconfirmed.')
    const end = offset + length - 1
    const response = await mediaRequest(address, origin, 'bytes=' + offset + '-' + end, signal)
    const range = response.headers.get('content-range')?.match(/^bytes (\d+)-(\d+)\/(\d+)$/)
    if (
      response.status !== 206 ||
      !range ||
      +range[1] !== offset ||
      +range[2] !== Math.min(end, +range[3] - 1) ||
      (total && total !== +range[3])
    ) {
      await response.body?.cancel()
      throw new Problem('This stream did not provide byte ranges. Inspection stopped.')
    }
    total = Number(range[3])
    address = response.url
    const block = await bytes(response, length)
    if (block.length !== Number(range[2]) - offset + 1) throw new Problem('Incomplete media response.')
    remaining -= block.length
    return block
  }
  const first = await read(size, 0)
  const inspector = await mediaInfoFactory({ format: 'object', chunkSize: size })
  try {
    const result = await inspector.analyzeData(total, (n, pos) =>
      pos + n <= first.length ? first.subarray(pos, pos + n) : read(n, pos),
    )
    return { ...inspected(result), bytes: total }
  } catch (error) {
    if (error instanceof Problem) throw error
    throw new Problem('Could not read the video tracks. The source may have returned a non-video file.')
  } finally {
    inspector.close()
  }
}

function progress(count) {
  return count
    ? [
        new Transform({
          transform(chunk, _, next) {
            count(chunk.length)
            next(null, chunk)
          },
        }),
      ]
    : []
}

export async function serveMedia(req, res, item, download, captions, count) {
  const range = req.headers.range
  if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) throw new Problem('Invalid range.', 416)
  const controller = new AbortController()
  res.on('close', () => controller.abort())
  const timer = setTimeout(() => controller.abort(), 30000)
  let upstream
  try {
    upstream = await mediaRequest(item.url, item.origin, range, controller.signal, req.method)
  } finally {
    clearTimeout(timer)
  }
  if (![200, 206].includes(upstream.status)) {
    await upstream.body?.cancel()
    throw new Problem(
      'This media link is unavailable. Try refreshing the source.',
      upstream.status === 416 ? 416 : 502,
    )
  }
  for (const name of ['content-length', 'content-range', 'accept-ranges']) {
    const value = upstream.headers.get(name)
    if (value) res.setHeader(name, value)
  }
  const file = item.data.file
    .split(/[\\/]/)
    .at(-1)
    .replace(/[\x00-\x1f]/g, '')
    .slice(0, 200)
  const mime = upstream.headers.get('content-type')?.split(';')[0]
  const type = /^(video|audio)\/[a-z0-9.+-]+$/i.test(mime)
    ? mime
    : /\.mp4$/i.test(file)
      ? 'video/mp4'
      : 'application/octet-stream'
  res.setHeader('content-type', type)
  res.setHeader(
    'content-disposition',
    (download ? 'attachment' : 'inline') +
      "; filename*=UTF-8''" +
      encodeURIComponent(file.toWellFormed()).replaceAll("'", '%27'),
  )
  res.writeHead(upstream.status)
  if (req.method === 'HEAD') res.end()
  else {
    const parser = captions?.(range)
    await pipeline(upstream.body, ...(parser ? [parser] : []), ...progress(count), res)
  }
}

export async function serveArchive(res, ids, resolveFile, count) {
  const controller = new AbortController()
  res.on('close', () => controller.abort())
  async function* files() {
    for (const [i, id] of ids.entries()) {
      controller.signal.throwIfAborted()
      const item = await resolveFile(id)
      const timer = setTimeout(() => controller.abort(), 30000)
      let response
      try {
        response = await mediaRequest(item.url, item.origin, null, controller.signal)
      } finally {
        clearTimeout(timer)
      }
      if (response.status !== 200 || !response.body) {
        await response.body?.cancel()
        throw new Problem('One of the selected files is unavailable.')
      }
      const file = item.data.file
        .split(/[\\/]/)
        .at(-1)
        .replace(/[\x00-\x1f<>:"|?*]/g, '_')
        .slice(-180)
        .replace(/[. ]+$/, '')
      const name = String(i + 1).padStart(3, '0') + ' - ' + (file || 'file')
      const length = response.headers.get('content-length')
      yield {
        name,
        input: response.body,
        size: length && !response.headers.has('content-encoding') ? Number(length) : undefined,
      }
    }
  }
  res.setHeader('content-type', 'application/zip')
  res.setHeader('content-disposition', 'attachment; filename="ReelFiles.zip"')
  await pipeline(makeZip(files()), ...progress(count), res)
}
