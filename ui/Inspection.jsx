import React, { useEffect, useState } from 'react'
import { ScanLine } from 'lucide-react'
import { api, Spin } from './common.jsx'

const preference = 'reelfiles.autoInspect'

function loadPreference() {
  try {
    return localStorage.getItem(preference) === 'on'
  } catch {
    return false
  }
}

export function useInspection(rows, version, browsing, busy, replace, fail) {
  const [auto, setAuto] = useState(loadPreference)
  const [manual, setManual] = useState(null)
  const [failed, setFailed] = useState(new Set())
  const [active, setActive] = useState(null)

  function toggle(value) {
    if (
      value &&
      !confirm(
        'Inspect playable files without a saved inspection from this and future searches, including hidden results and files with reported tracks?\n\nReelFiles reads up to 16 MiB per file, one at a time. Opening links can start provider transfers. This stays on until you turn it off.',
      )
    )
      return
    setAuto(value)
    try {
      if (value) localStorage.setItem(preference, 'on')
      else localStorage.removeItem(preference)
    } catch {
      fail('Could not save your inspection preference. It will apply until you close the app.')
    }
  }

  useEffect(() => {
    setFailed(new Set())
  }, [version])
  useEffect(() => {
    setManual(null)
  }, [version, browsing])

  const candidates = rows.filter(
    (row) => row.playable && !row.sample && row.evidence !== 'inspected' && (auto || manual?.has(row.id)),
  )
  const remaining = candidates.filter((row) => !failed.has(row.id))
  const next = remaining[0]?.id
  useEffect(() => {
    if (active || busy || !browsing) return
    if (!next) {
      if (manual) setManual(null)
      return
    }
    setActive(next)
    api('inspect', { id: next, reuse: true })
      .then(replace)
      .catch(() => setFailed((prev) => new Set(prev).add(next)))
      .finally(() => setActive(null))
  }, [next, active, browsing, busy, manual, replace])

  function inspectVisible(targets) {
    if (
      !confirm(
        'Inspect ' +
          targets.length +
          ' visible files, one at a time? This reads up to 16 MiB per file and can trigger provider transfers.',
      )
    )
      return
    setFailed(new Set())
    setManual(new Set(targets.map((row) => row.id)))
  }

  function stop() {
    if (auto) toggle(false)
    setManual(null)
  }

  return { auto, toggle, active, manual, stop, inspectVisible, failed, remaining: remaining.length }
}

export function InspectionBar({ rows, visible, inspection, preview }) {
  const { auto, toggle, active, manual, stop, inspectVisible, failed, remaining } = inspection
  const targets = visible.filter((r) => !r.sample && r.playable && r.evidence === 'unknown')
  const inspected = rows.filter((r) => r.evidence === 'inspected').length
  const reused = rows.filter((r) => r.savedInspection).length
  const reported = rows.filter((r) => r.evidence === 'reported').length
  const unavailable = rows.filter((r) => failed.has(r.id) && r.evidence !== 'inspected').length
  return (
    <div className="batch between wrap">
      <label className="check">
        <input
          type="checkbox"
          checked={auto}
          disabled={!!manual}
          onChange={(e) => toggle(e.target.checked)}
        />
        Auto-inspect playable files
      </label>
      {preview || !rows.length ? (
        <span>Applies to all files in real searches · Up to 16 MiB per playable link</span>
      ) : (
        <span aria-live="polite">
          {active && (
            <>
              <Spin />
              {remaining ? 'Inspecting · ' + remaining + ' left' : 'Finishing current file'} ·{' '}
            </>
          )}
          Subtitles · {inspected} inspected{reused > 0 && ' (' + reused + ' reused)'} · {reported} reported ·{' '}
          {rows.length - inspected - reported} unknown
          {unavailable > 0 && ' · ' + unavailable + (unavailable === 1 ? ' check failed' : ' checks failed')}
        </span>
      )}
      {active || manual ? (
        <button className="text" onClick={stop} disabled={!manual && !auto}>
          Stop after this file
        </button>
      ) : (
        !auto &&
        targets.length > 0 && (
          <button className="text" onClick={() => inspectVisible(targets)}>
            <ScanLine /> Inspect unknowns
          </button>
        )
      )}
    </div>
  )
}
