import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileKey } from './fileInfo.js'

const linkLifetime = 7 * 24 * 60 * 60 * 1000

function identity({ data, url, videoHash }) {
  const torrent = fileKey(data)
  const video = videoHash && data.exactBytes
  if (!torrent && !video && !url) return
  const parts = torrent
    ? ['torrent', torrent]
    : video
      ? ['video', videoHash, data.exactBytes]
      : ['link', url, data.video, data.file, data.hash]
  return {
    id: createHash('sha256').update(JSON.stringify(parts)).digest('hex'),
    temporary: !torrent && !video,
    expectedBytes: data.exactBytes,
  }
}

function open(configPath) {
  if (!configPath) return new DatabaseSync(':memory:')
  const folder = dirname(configPath)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const path = join(folder, 'inspections.sqlite')
  writeFileSync(path, '', { flag: 'a', mode: 0o600 })
  return new DatabaseSync(path)
}

export function inspectionCache(configPath) {
  let db, lookup, insert, prune, count
  let generation = 0

  function disable() {
    db?.close()
    db = null
  }

  try {
    db = open(configPath)
    db.exec('CREATE TABLE IF NOT EXISTS inspections (id TEXT PRIMARY KEY, saved INTEGER, facts TEXT)')
    lookup = db.prepare('SELECT saved, facts FROM inspections WHERE id = ?')
    insert = db.prepare('INSERT OR REPLACE INTO inspections (id, saved, facts) VALUES (?, ?, ?)')
    prune = db.prepare(
      'DELETE FROM inspections WHERE rowid <= (SELECT rowid FROM inspections ORDER BY rowid DESC LIMIT 1 OFFSET 10000)',
    )
    count = db.prepare('SELECT COUNT(*) AS n FROM inspections')
  } catch {
    disable()
  }

  function restore(item) {
    if (!db || item.data.evidence === 'inspected') return false
    const key = identity(item)
    item.inspectionKey = key
    if (!key) return false
    try {
      const row = lookup.get(key.id)
      if (!row || (key.temporary && Date.now() - row.saved >= linkLifetime)) return false
      const facts = JSON.parse(row.facts)
      if (
        facts?.evidence !== 'inspected' ||
        !Array.isArray(facts.subs) ||
        !Array.isArray(facts.audio) ||
        !facts.bytes ||
        (key.expectedBytes && facts.bytes !== key.expectedBytes)
      )
        return false
      Object.assign(item.data, facts, { exactBytes: facts.bytes, savedInspection: row.saved })
      return true
    } catch (error) {
      if (!(error instanceof SyntaxError)) disable()
      return false
    }
  }

  function writer(item) {
    const key = item.inspectionKey
    const start = generation
    return (facts) => {
      if (!db || !key || start !== generation || (key.expectedBytes && facts.bytes !== key.expectedBytes))
        return
      try {
        insert.run(key.id, Date.now(), JSON.stringify(facts))
        prune.run()
      } catch {
        disable()
      }
    }
  }

  function stats(clear) {
    if (clear && db) {
      db.exec('DELETE FROM inspections')
      generation++
    }
    return { available: !!db, count: db ? count.get().n : 0 }
  }

  return { restore, writer, stats, close: disable }
}
