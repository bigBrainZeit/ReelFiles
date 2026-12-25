import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export function openCache(configPath, filename) {
  if (!configPath) return new DatabaseSync(':memory:')
  const folder = dirname(configPath)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const path = join(folder, filename)
  writeFileSync(path, '', { flag: 'a', mode: 0o600 })
  return new DatabaseSync(path)
}
