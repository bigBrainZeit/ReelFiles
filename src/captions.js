import { SubtitleStream } from 'matroska-subtitles'
import { language } from './metadata.js'

// Extract text from the same byte ranges used by the player, including seeks.
export function captions(res) {
  let header
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
  res.write(': connected\n\n')
  function send(data) {
    if (!res.destroyed && !res.writableNeedDrain) res.write('data: ' + JSON.stringify(data) + '\n\n')
  }
  return (range) => {
    const seeking = range && !range.startsWith('bytes=0-')
    if (seeking && !header) return
    const parser = new SubtitleStream(seeking ? header : undefined)
    const stop = () => {
      parser.decoderWrite = () => {}
    }
    parser.decoder.on('error', stop)
    parser.on('tracks', (tracks) => {
      if (!tracks.length) return stop()
      header = parser
      send({
        tracks: tracks.map((t) => ({
          number: t.number,
          language: language(t.language),
          name: t.name?.slice(0, 120),
        })),
      })
    })
    parser.on('subtitle', ({ time, duration, text }, number) => {
      if (duration > 0 && time >= 0 && text)
        send({
          number,
          time,
          duration,
          text: text
            .slice(0, 8192)
            .replace(/\{\\[^}]*\}/g, '')
            .replace(/\\N/g, '\n'),
        })
    })
    return parser
  }
}
