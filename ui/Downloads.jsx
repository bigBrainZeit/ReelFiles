import React, { createContext, useContext, useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { api, ErrorNote, Modal, size } from './common.jsx'

const Queue = createContext(null)
export function useDownload() {
  const enqueue = useContext(Queue)
  return (rows, zip = false) => {
    if (
      zip &&
      !confirm(
        'Download ' +
          rows.length +
          ' selected files together in one ZIP? Opening the links can start provider transfers. Keep ReelFiles running until the download finishes.',
      )
    )
      return
    enqueue({
      ids: rows.map((r) => r.id),
      zip,
      name: zip ? rows.length + ' files · ReelFiles.zip' : rows[0].file,
    })
  }
}

export function DownloadButton({ rows, zip = false, children }) {
  const download = useDownload()
  return (
    <button className={zip ? 'text' : ''} onClick={() => download(rows, zip)}>
      <Download />
      {children || 'Download'}
    </button>
  )
}

const active = (job) => ['waiting', 'sending'].includes(job.state)

export function Downloads({ children, notification }) {
  const [jobs, set] = useState([])
  const [open, show] = useState(false)
  const pending = jobs.filter(active)
  const keys = pending.map((j) => j.id).join(',')
  function patch(id, data) {
    set((list) => list.map((job) => (job.id === id ? { ...job, ...data } : job)))
  }
  async function begin({ ids, zip, name }, previous) {
    try {
      const data = await api('download', { ids, zip })
      const next = { ids, zip, name, ...data, state: 'waiting' }
      set((list) => [next, ...list.filter((j) => j !== previous)])
    } catch (e) {
      set((list) => [
        { id: crypto.randomUUID(), ids, zip, name, state: 'failed', error: e.message },
        ...list.filter((j) => j !== previous),
      ])
    }
    show(true)
  }
  useEffect(() => {
    if (!keys) return
    let stopped = false,
      timer
    async function poll() {
      await Promise.all(
        keys.split(',').map(async (id) => {
          try {
            const data = await api('download-status', { id })
            if (!stopped) patch(id, data)
          } catch (e) {
            if (!stopped) patch(id, { state: 'failed', error: e.message })
          }
        }),
      )
      if (!stopped) timer = setTimeout(poll, 500)
    }
    poll()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [keys])
  async function cancel(job) {
    try {
      patch(job.id, await api('download-status', { id: job.id, cancel: true }))
    } catch (e) {
      patch(job.id, { error: e.message })
    }
  }
  function close() {
    set(jobs.filter(active))
    show(false)
  }
  return (
    <Queue.Provider value={begin}>
      {children}
      {jobs.map((job) => job.url && <iframe key={job.id} hidden title="Save file" src={job.url} />)}
      <div className="notifications wrap">
        {jobs.length > 0 && !open && (
          <button className="toast" onClick={() => show(true)}>
            <Download />
            {pending.length
              ? 'Downloading · ' + pending.length
              : jobs.some((j) => j.error)
                ? 'Download failed'
                : 'View downloads'}
          </button>
        )}
        {notification}
      </div>
      {open && (
        <Modal title="Downloads" close={close}>
          {jobs.map((job) => (
            <section key={job.id}>
              <p className="break">{job.name}</p>
              {active(job) && (
                <>
                  <progress max={job.total} value={job.total ? job.sent : undefined} />
                  <p>{job.sent ? size(job.sent) + ' sent' : 'Preparing download…'}</p>
                  <button onClick={() => cancel(job)}>Cancel download</button>
                </>
              )}
              {job.state === 'sent' && (
                <p>Sent {size(job.sent)} to the download manager. Check your saved file there.</p>
              )}
              {job.state === 'cancelled' && <p>Download cancelled.</p>}
              <ErrorNote message={job.error} />
              {job.state === 'failed' && (
                <button className="primary" onClick={() => begin(job, job)}>
                  Retry download
                </button>
              )}
            </section>
          ))}
          <button onClick={close}>{pending.length ? 'Continue in background' : 'Close download'}</button>
        </Modal>
      )}
    </Queue.Provider>
  )
}
