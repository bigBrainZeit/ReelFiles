import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Problem, reason } from './http.js'
import { captions } from './captions.js'
import { serveMedia } from './media.js'

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
}

async function input(req, limit = 64000) {
  if (
    req.method !== 'POST' ||
    req.headers['x-reelfiles'] !== '1' ||
    req.headers['content-type'] !== 'application/json'
  )
    throw new Problem('Use the local app.', 403)
  let size = 0,
    chunks = []
  for await (const chunk of req) {
    if ((size += chunk.length) > limit) throw new Problem('Request too large.', 413)
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    throw new Problem('Invalid input.')
  }
}

export function createHttpServer({ ready, api, get, resolve, casts, castOrigin, castKey, download }) {
  const streams = new Map()
  const server = createServer(async (req, res) => {
    const json = (data) => {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(data))
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' https://images.metahub.space https://episodes.metahub.space https://live.metahub.space https://image.tmdb.org https://artworks.thetvdb.com data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'",
    )
    try {
      await ready
      const port = server.address().port
      const local = ['127.0.0.1:' + port, 'localhost:' + port]
      const requestUrl = new URL(req.url, 'http://127.0.0.1')
      const path = decodeURIComponent(requestUrl.pathname)
      const prefix = '/cast/' + castKey() + '/'
      if (path.startsWith(prefix)) {
        if (
          !local.includes(req.headers.host) &&
          (!castOrigin || req.headers.host !== new URL(castOrigin).host)
        )
          throw new Problem('Invalid host.', 403)
        res.setHeader('Access-Control-Allow-Origin', '*')
        res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type')
        res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS')
        if (req.method === 'OPTIONS') {
          res.writeHead(204)
          return res.end()
        }
        if (!['GET', 'HEAD'].includes(req.method)) throw new Problem('Invalid method.', 405)
        const route = path.slice(prefix.length)
        if (route === 'manifest.json')
          return json({
            id: 'local.reelfiles.cast',
            name: 'ReelFiles Cast',
            version: '1.0.0',
            description: 'Files you chose in ReelFiles',
            resources: ['stream'],
            types: ['movie', 'series'],
            idPrefixes: ['tt'],
            catalogs: [],
          })
        if (route.startsWith('stream/') && route.endsWith('.json')) {
          const item = casts.get(route.slice(7, -5))
          return json({
            streams: item
              ? [
                  {
                    name: 'ReelFiles Cast',
                    title: item.data.file,
                    url: server.castBase() + '/file/' + item.castId,
                    behaviorHints: { filename: item.data.file, notWebReady: true },
                  },
                ]
              : [],
            cacheMaxAge: 0,
          })
        }
        const item = [...casts.values()].find((c) => route === 'file/' + c.castId)
        if (!item) throw new Problem('Cast unavailable.', 404)
        return await serveMedia(req, res, await resolve(item), false)
      }
      const publicPage = req.method === 'GET' && path === '/'
      const crossSite =
        (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) ||
        req.headers['sec-fetch-site'] === 'cross-site'
      if (!local.includes(req.headers.host) || (!publicPage && crossSite))
        throw new Problem('Local access only.', 403)
      if (path.startsWith('/api/'))
        return json(
          await api(
            path.slice(5),
            await input(req, ['/api/select', '/api/download'].includes(path) ? 1024 * 1024 : undefined),
          ),
        )
      if (!['GET', 'HEAD'].includes(req.method)) throw new Problem('Invalid method.', 405)
      if (path.startsWith('/download/') && req.method === 'GET')
        return await download.send(req, res, path.slice(10))
      const subtitle = /^\/media\/([\w-]+)\/captions$/.exec(path)
      if (subtitle && req.method === 'GET') {
        const id = get(subtitle[1]).data.id + requestUrl.search
        const watch = captions(res)
        streams.set(id, watch)
        res.on('close', () => {
          if (streams.get(id) === watch) streams.delete(id)
        })
        return
      }
      const media = /^\/media\/([\w-]+)$/.exec(path)
      if (media)
        return await serveMedia(req, res, get(media[1]), false, streams.get(media[1] + requestUrl.search))
      const file = path === '/' ? '/index.html' : path
      if (!/^\/(?:index\.html|assets\/[a-zA-Z0-9._-]+)$/.test(file) || !existsSync(join(dist, file)))
        throw new Problem('Not found.', 404)
      res.setHeader('Content-Type', types[extname(file)] || 'application/octet-stream')
      res.end(readFileSync(join(dist, file)))
    } catch (error) {
      if (res.headersSent) return res.destroy()
      res.statusCode = error.status || 502
      json({ error: reason(error) })
    }
  })

  server.castBase = () => (castOrigin || 'http://127.0.0.1:' + server.address().port) + '/cast/' + castKey()
  return server
}
