import { randomBytes } from 'node:crypto'
import { readFile, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Problem } from './http.js'
import { validMetadata } from './titleService.js'

function validSource(source) {
  if (
    typeof source?.id !== 'string' ||
    typeof source.address !== 'string' ||
    typeof source.label !== 'string' ||
    typeof source.enabled !== 'boolean'
  )
    return false
  if (source.kind === 'prowlarr') return typeof source.key === 'string' && !source.catalogs
  return (
    ['addon', 'catalog'].includes(source.kind) &&
    Array.isArray(source.streamTypes) &&
    Array.isArray(source.catalogs) &&
    source.catalogs.every(
      (c) =>
        typeof c?.name === 'string' &&
        (!c.genres || Array.isArray(c.genres)) &&
        (!c.genreRequired || c.genres?.length),
    )
  )
}

export async function settings(path, storage) {
  const result = {
    config: { sources: [], token: '' },
    remember: false,
    warning: '',
    locked: false,
    change,
  }
  let changing = false
  if (!path) return result
  let text
  try {
    text = await readFile(path, 'utf8')
  } catch (e) {
    if (e.code !== 'ENOENT') lock()
    return result
  }
  try {
    let data = JSON.parse(text)
    const encrypted = data?.encrypted
    if (encrypted)
      data = JSON.parse((await storage.decryptStringAsync(Buffer.from(encrypted, 'base64'))).result)
    const { token, sources, checker, metadata } = data
    if (
      typeof token !== 'string' ||
      (metadata !== undefined && !validMetadata(metadata)) ||
      !Array.isArray(sources) ||
      !sources.every(validSource)
    )
      throw Error()
    result.config = { token, sources, checker, metadata }
    result.remember = true
    if (storage && !encrypted) {
      try {
        await save(result.config, true)
      } catch {
        result.warning =
          'Existing settings are still unencrypted. Check OS storage, or turn off Remember connections to remove them.'
      }
    }
  } catch {
    lock()
  }
  return result

  function lock() {
    result.locked = true
    result.warning =
      'Saved settings could not be opened. The original file is untouched. Reopen in the desktop app or recover ~/.reelfiles/settings.json. You can continue with temporary connections.'
  }
  async function change(patch, remember = result.remember) {
    if (changing) throw new Problem('A settings change is in progress. Try again.')
    changing = true
    try {
      const next = { ...result.config, ...patch }
      if (remember || result.remember) await save(next, remember)
      result.config = next
    } finally {
      changing = false
    }
  }

  async function save(next, enabled) {
    if (!path) throw new Problem('No settings folder is configured.')
    if (result.locked) throw new Problem(result.warning)
    const temp = path + '.' + randomBytes(12).toString('hex')
    try {
      if (!enabled) {
        if (result.remember) await rm(path, { force: true })
      } else {
        let json = JSON.stringify(next)
        if (storage) {
          if (!(await storage.isAsyncEncryptionAvailable()))
            throw new Problem('OS encryption is unavailable. Unlock your credential store and try again.')
          json = JSON.stringify({ encrypted: (await storage.encryptStringAsync(json)).toString('base64') })
        }
        await mkdir(dirname(path), { recursive: true, mode: 0o700 })
        await writeFile(temp, json, { mode: 0o600, flag: 'wx' })
        await rename(temp, path)
      }
    } catch (e) {
      await rm(temp, { force: true }).catch(() => {})
      if (e instanceof Problem) throw e
      throw new Problem(
        'Could not update settings. Check write permissions and OS encryption. Your changes were not applied.',
      )
    }
    result.remember = enabled
    result.warning = ''
  }
}
