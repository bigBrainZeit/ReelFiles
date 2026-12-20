import { lookup } from 'node:dns'
import { isIP } from 'node:net'
import ipaddr from 'ipaddr.js'
import { Agent, fetch } from 'undici'

export class Problem extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

export function endpoint(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Problem('Enter a complete HTTP or HTTPS address.')
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash)
    throw new Problem('Use HTTP or HTTPS without a password or fragment in the address.')
  return url
}

export function publicIP(address) {
  return ipaddr.process(address).range() === 'unicast'
}

const mediaAgent = new Agent({
  connect: {
    lookup(host, options, done) {
      lookup(host, { ...options, all: true }, (error, list) => {
        if (error) return done(error)
        const valid = list.filter((x) => publicIP(x.address))
        if (!valid.length) return done(new Error('Private destination'))
        if (options.all) done(null, valid)
        else done(null, valid[0].address, valid[0].family)
      })
    },
  },
})

export async function mediaRequest(address, trustedOrigin, range, signal, method = 'GET') {
  let url = endpoint(address)
  for (let i = 0; i < 7; i++) {
    const trusted = url.origin === trustedOrigin
    const host = url.hostname.replace(/^\[|\]$/g, '')
    if (!trusted && isIP(host) && !publicIP(host))
      throw new Problem('The media points to a different private server.')
    const response = await fetch(url, {
      redirect: 'manual',
      method,
      signal,
      ...(trusted ? {} : { dispatcher: mediaAgent }),
      headers: { 'accept-encoding': 'identity', ...(range ? { range } : {}) },
    })
    if (![301, 302, 303, 307, 308].includes(response.status)) return response
    await response.body?.cancel()
    const location = response.headers.get('location')
    if (!location) break
    url = endpoint(new URL(location, url))
  }
  throw new Problem('Media redirect failed.')
}

export async function bytes(response, limit) {
  const chunks = []
  let total = 0
  for await (const chunk of response.body) {
    total += chunk.length
    if (total > limit) throw new Problem('The upstream response exceeded the size limit.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

export async function jsonRequest(url, options = {}, expectedStatus) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: 'error', ...options })
  if (!res.ok || (expectedStatus && res.status !== expectedStatus)) {
    await res.body?.cancel()
    throw new Problem(
      'Service returned HTTP ' +
        res.status +
        ([401, 403].includes(res.status)
          ? '. Check access settings.'
          : res.status === 429
            ? '. Try again later.'
            : ''),
      502,
    )
  }
  if (res.status === 204) return null
  return JSON.parse((await bytes(res, 20 * 1024 * 1024)).toString())
}

export function reason(error) {
  return error instanceof Problem
    ? error.message
    : error.name === 'TimeoutError'
      ? 'The service timed out.'
      : 'Request failed. Check the service address, network and credentials.'
}
