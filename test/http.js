import assert from 'node:assert/strict'
import { once } from 'node:events'

export async function listen(t, server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    if (!server.listening) return
    server.closeAllConnections()
    return new Promise((resolve) => server.close(resolve))
  })
  return 'http://127.0.0.1:' + server.address().port
}

export function localApi(origin) {
  return async (route, body = {}, status = 200) => {
    const res = await fetch(origin + '/api/' + route, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-reelfiles': '1' },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    assert.equal(res.status, status, JSON.stringify(data))
    return data
  }
}
