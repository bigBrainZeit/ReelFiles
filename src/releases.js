import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { Problem } from './http.js'

const repo = 'https://api.github.com/repos/bigBrainZeit/ReelFiles'
const assetHosts = new Set([
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
  'github-releases.githubusercontent.com',
])
export const packages = {
  'darwin-arm64': 'ReelFiles-macOS-arm64.zip',
  'win32-x64': 'ReelFiles-Portable-x64.exe',
}

function version(value) {
  if (typeof value !== 'string' || !/^\d+\.\d+\.\d+$/.test(value)) return
  const parts = value.split('.')
  if (parts.every((p) => String(Number(p)) === p && Number(p) <= 65535)) return parts.map(Number)
}

export function selectUpdate(release, installed, platform) {
  if (release.draft || release.prerelease) return null
  const current = version(installed)
  const tag = release.tag_name
  const next = typeof tag === 'string' && tag.startsWith('v') && version(tag.slice(1))
  if (!current || !next) throw new Problem('Expected a stable ReelFiles version such as v1.2.3.')
  const difference = next.findIndex((value, i) => value !== current[i])
  if (difference < 0 || next[difference] < current[difference]) return null
  const name = packages[platform]
  const matches = release.assets?.filter((a) => a.name === name && a.state === 'uploaded')
  if (!name || matches?.length !== 1) throw new Problem('This release has no unique build for this computer.')
  const { id, size, digest } = matches[0]
  if (
    !Number.isSafeInteger(id) ||
    id < 1 ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > 1024 ** 3 ||
    !/^sha256:[a-f0-9]{64}$/.test(digest)
  )
    throw new Problem('The update is missing a valid size or SHA-256 digest.')
  return { version: tag.slice(1), id, name, size, digest }
}

async function github(request, path, token, signal, binary = false) {
  const response = await request(repo + path, {
    redirect: 'manual',
    signal,
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: binary ? 'application/octet-stream' : 'application/vnd.github+json',
      'User-Agent': 'ReelFiles',
      'X-GitHub-Api-Version': '2026-03-10',
    },
  })
  if (response.status === 200) return response
  await response.body?.cancel()
  if (response.status === 404 && path === '/releases/latest') return null
  if (binary && response.status === 302) {
    const target = new URL(response.headers.get('location'))
    if (
      target.protocol !== 'https:' ||
      target.username ||
      target.password ||
      target.port ||
      !assetHosts.has(target.hostname)
    )
      throw new Problem('Unexpected GitHub download location.')
    const download = await request(target, { redirect: 'error', signal })
    if (download.status === 200) return download
    await download.body?.cancel()
    throw new Problem('GitHub could not deliver the update. Check again.')
  }
  if ([401, 403, 404].includes(response.status))
    throw new Problem(
      'Check GitHub access to bigBrainZeit/ReelFiles and Contents read permission, or try again later.',
    )
  throw new Problem('GitHub returned HTTP ' + response.status + '. Try again later.')
}

export async function latest(token, installed, platform, request = fetch) {
  const signal = AbortSignal.timeout(20000)
  const response = await github(request, '/releases/latest', token, signal)
  if (!response) {
    // A private repository also returns 404 for an account without access.
    const list = await github(request, '/releases?per_page=1', token, signal)
    await list.body?.cancel()
    return { status: 'unreleased' }
  }
  const update = selectUpdate(await response.json(), installed, platform)
  return update ? { status: 'available', update } : { status: 'current' }
}

export async function downloadUpdate(token, update, destination, request = fetch) {
  const signal = AbortSignal.timeout(10 * 60 * 1000)
  const response = await github(request, '/releases/assets/' + update.id, token, signal, true)
  const hash = createHash('sha256')
  let size = 0
  await pipeline(
    response.body,
    async function* (stream) {
      for await (const chunk of stream) {
        size += chunk.length
        if (size > update.size) throw new Problem('Update exceeded the published size.')
        hash.update(chunk)
        yield chunk
      }
    },
    createWriteStream(destination, { flags: 'wx', mode: 0o600 }),
    { signal },
  )
  if (size !== update.size || 'sha256:' + hash.digest('hex') !== update.digest)
    throw new Problem('Update verification failed. The installed app is unchanged.')
}
