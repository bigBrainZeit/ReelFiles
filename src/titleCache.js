import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const day = 86400000

export function titleCache(configPath) {
  let db,
    generation = 0
  const pending = new Map()
  function close() {
    db?.close()
    db = null
    pending.clear()
    generation++
  }
  try {
    let path = ':memory:'
    if (configPath) {
      mkdirSync(dirname(configPath), { recursive: true, mode: 0o700 })
      path = join(dirname(configPath), 'titles.sqlite')
      writeFileSync(path, '', { flag: 'a', mode: 0o600 })
    }
    db = new DatabaseSync(path)
    db.exec(
      'CREATE TABLE IF NOT EXISTS titles (id TEXT PRIMARY KEY, native TEXT UNIQUE, saved INTEGER, data TEXT)',
    )
    prune()
  } catch {
    close()
  }
  function prune() {
    db.prepare('DELETE FROM titles WHERE saved <= ?').run(Date.now() - day)
    db.exec(
      'DELETE FROM titles WHERE rowid <= (SELECT rowid FROM titles ORDER BY rowid DESC LIMIT 1 OFFSET 1000)',
    )
  }
  function stats(clear = false) {
    if (db) {
      try {
        if (clear) {
          generation++
          pending.clear()
          db.exec('DELETE FROM titles')
        }
        prune()
        return { available: true, count: db.prepare('SELECT count(*) AS count FROM titles').get().count }
      } catch {
        close()
      }
    }
    return { available: false, count: 0 }
  }
  async function get(started, provider, language, resource, id, load) {
    if (started !== generation) return load()
    const prefix = [provider, language, resource, ''].join('/')
    const key = prefix + id
    if (db) {
      try {
        const row = db
          .prepare('SELECT data FROM titles WHERE (id = ? OR native = ?) AND saved > ?')
          .get(key, key, Date.now() - day)
        if (row) return JSON.parse(row.data)
      } catch {
        close()
      }
    }
    if (pending.has(key)) return pending.get(key)
    const task = load()
      .then((data) => {
        if (db && started === generation && data && (!Array.isArray(data) || data.length)) {
          const native = data[provider + 'Id']
          const json = JSON.stringify(data)
          if (json.length <= 1024 * 1024) {
            try {
              db.prepare('INSERT OR REPLACE INTO titles VALUES (?,?,?,?)').run(
                prefix + (data.id || id),
                native ? prefix + native : null,
                Date.now(),
                json,
              )
              prune()
            } catch {
              close()
            }
          }
        }
        return data
      })
      .finally(() => {
        if (generation === started) pending.delete(key)
      })
    pending.set(key, task)
    return task
  }
  return { reader: () => get.bind(null, generation), stats, close }
}
