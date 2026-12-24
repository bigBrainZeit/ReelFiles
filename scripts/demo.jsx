import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '../ui/style.css'
import { Files } from '../ui/Files.jsx'
import { Details } from '../ui/Details.jsx'

const root = document.getElementById('root')
const title = root.textContent
const rows = [720, 1080, 2160].flatMap((resolution) =>
  ['WEBRip', 'WEB-DL', 'BluRay', 'Remux'].map((format, i) => {
    const codec = resolution === 2160 ? 'HEVC' : 'AVC'
    const duration = 7200
    const bitrate = Math.round(3000000 * (resolution / 720) ** 2 * (1 + i))
    return {
      id: resolution + '-' + format,
      file: [title.replaceAll(/\s+/g, '.'), resolution + 'p', format, codec, 'mkv'].join('.'),
      resolution,
      format,
      codec,
      duration,
      bitrate,
      bytes: (bitrate * duration) / 8,
      source: 'Demo source ' + (1 + (i % 2)),
      hdr: resolution === 2160 && i > 1 ? 'HDR10' : '',
      audio: i < 2 ? [{ lang: 'en' }] : [{ lang: 'en' }, { lang: 'cs' }],
      subs:
        i === 0
          ? []
          : [
              { lang: 'en', forced: false },
              { lang: i === 1 ? 'cs' : 'sk', forced: i === 2 },
            ],
      evidence: i === 0 ? 'unknown' : i === 1 ? 'reported' : 'inspected',
    }
  }),
)

function Demo() {
  const [selected, detail] = useState()
  return (
    <main className="contain">
      <div className="feature">
        <div>
          <div className="overline">ReelFiles · Offline demo</div>
          <h1>{title}</h1>
          <p>These files and track details are simulated. Try sorting, filtering or opening a filename.</p>
        </div>
      </div>
      <Files rows={rows} preferences={{}} actions={{ detail }} />
      {selected && <Details row={selected} close={() => detail(null)} />}
    </main>
  )
}

createRoot(root).render(<Demo />)
