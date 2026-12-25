import { randomUUID } from 'node:crypto'
import { Problem, reason } from './http.js'
import { serveArchive, serveMedia } from './media.js'

export function downloads(get, resolve) {
  const jobs = new Map()
  function lookup(id) {
    const job = jobs.get(id)
    if (!job) throw new Problem('Download expired. Retry to get a new link.', 404)
    return job
  }
  function finish(job, state, error) {
    if (job.state !== 'waiting' && job.state !== 'sending') return
    clearTimeout(job.timer)
    job.state = state
    job.error = error
    job.res = null
    job.timer = setTimeout(() => jobs.delete(job.id), 60000).unref()
  }
  function create(ids, zip) {
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 20000 ||
      (!zip && ids.length !== 1) ||
      new Set(ids).size !== ids.length ||
      !ids.every((id) => get(id).data.playable)
    )
      throw new Problem('Choose between 1 and 20,000 distinct playable files.')
    const id = randomUUID()
    const job = { id, ids, zip, state: 'waiting', sent: 0 }
    job.timer = setTimeout(() => jobs.delete(id), 60000).unref()
    jobs.set(id, job)
    return { id, url: '/download/' + id }
  }
  function status(id, cancel) {
    const job = lookup(id)
    if (cancel) {
      const response = job.res
      finish(job, 'cancelled')
      response?.destroy()
    }
    const { state, error, sent, total } = job
    return { state, error, sent, total }
  }
  async function send(req, res, id) {
    const job = lookup(id)
    if (job.state !== 'waiting') throw new Problem('Download already requested.', 404)
    clearTimeout(job.timer)
    job.state = 'sending'
    job.res = res
    const count = (n) => {
      job.sent += n
      job.total = Number(res.getHeader('content-length')) || undefined
    }
    const file = async (id) => {
      const item = await resolve(get(id))
      if (res.destroyed) throw new Problem('Download cancelled.')
      return item
    }
    try {
      if (job.zip) await serveArchive(res, job.ids, file, count)
      else await serveMedia(req, res, await file(job.ids[0]), { download: true, count })
      finish(job, 'sent')
    } catch (e) {
      finish(
        job,
        'failed',
        e instanceof Problem ? reason(e) : 'Download interrupted. Check the source and retry.',
      )
      if (res.headersSent) res.destroy()
      else res.writeHead(204).end()
    }
  }
  return { create, status, send }
}
