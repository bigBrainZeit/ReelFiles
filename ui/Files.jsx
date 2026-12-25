import React, { useState } from 'react'
import { SlidersHorizontal, Search, RefreshCw, Plus, RotateCw, TriangleAlert } from 'lucide-react'
import { Bulk, useSelection } from './Bulk.jsx'
import { AvailabilityBar } from './Availability.jsx'
import { baseFilters, defaultSort, matches, sorted, unknown } from './filter.js'
import { InspectionBar } from './Inspection.jsx'
import { Spin } from './common.jsx'
import { Filters } from './Filters.jsx'
import { FileRow } from './FileRow.jsx'
import { FileSort, SortHeader } from './FileSort.jsx'
import './matching.css'

export function Files({
  preferences,
  retry,
  rows,
  status,
  reload,
  states = {},
  setup,
  actions,
  general = false,
  series = false,
}) {
  const [f, set] = useState(preferences.f || baseFilters),
    [sort, order] = useState(preferences.sort || defaultSort),
    [show, toggle] = useState(!!preferences.show)
  React.useLayoutEffect(() => {
    Object.assign(preferences, { f, sort, show })
  }, [f, sort, show, preferences])
  const data = sorted(
    rows.filter((row) => matches(row, f)),
    sort,
  )
  const selection = useSelection(data, preferences)
  const pending = Object.values(states).filter((s) => s.loading)
  const failed = Object.values(states).filter((s) => s.error)
  return (
    <div className={'workspace ' + (show ? 'show' : '')}>
      <Filters rows={rows} f={f} set={set} live={!!status} series={series} />
      <div className="comparison">
        <div className="toolbar">
          <h2>
            Files{' '}
            <span>
              {data.length}
              {data.length !== rows.length && ' / ' + rows.length}
            </span>
          </h2>
          <button className="mobile icon" aria-label="Filters" onClick={() => toggle(!show)}>
            <SlidersHorizontal />
          </button>
          <label className="quick">
            <Search />
            <input
              placeholder="Filter files…"
              value={f.term}
              onChange={(e) => set({ ...f, term: e.target.value })}
            />
          </label>
          <FileSort sort={sort} order={order} />
          {reload && (
            <button
              disabled={pending.length > 0}
              onClick={reload}
              className="icon bordered"
              title="Refresh files"
              aria-label="Refresh files"
            >
              <RefreshCw />
            </button>
          )}
        </div>
        {status && <AvailabilityBar status={status} rows={rows} />}
        <Bulk selection={selection} />
        {actions.inspection && <InspectionBar rows={rows} visible={data} inspection={actions.inspection} />}
        {pending.length > 0 && (
          <div className="hint">
            <Spin />
            Waiting for {pending.map((s) => s.label).join(', ')}…
          </div>
        )}
        {failed.map((s) => (
          <div className="error" key={s.id}>
            <TriangleAlert />
            {s.label} · {s.error}{' '}
            <button className="text" onClick={() => retry(s)}>
              Retry {s.label}
            </button>
          </div>
        ))}
        {f.subs && f.unknown && !f.verified && (
          <p className="hint">
            {data.filter(unknown).length} files with unknown tracks included. Uncheck “Include unknowns” for
            matches only.
          </p>
        )}
        {data.length > 0 ? (
          <>
            <table>
              <thead>
                <tr>
                  <SortHeader sort={sort} order={order} field="file">
                    File
                  </SortHeader>
                  <SortHeader sort={sort} order={order} field="bytes">
                    Size
                  </SortHeader>
                  <th>Audio</th>
                  <th>Embedded subs</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {data.map((row) => (
                  <FileRow
                    checkbox={selection.checkbox}
                    key={row.id}
                    row={row}
                    actions={actions}
                    filters={f}
                  />
                ))}
              </tbody>
            </table>
            <p className="foot">
              * Forced only · A checkmark means the tracks were inspected. Open a file for all languages.
            </p>
          </>
        ) : (
          !pending.length && (
            <div className="empty">
              <Search />
              <h3>
                {rows.length
                  ? 'No files match your filters'
                  : !Object.keys(states).length
                    ? 'Connect a source'
                    : 'No files returned'}
              </h3>
              <p>
                {rows.length
                  ? 'Review the active filters or reset them to show every file.'
                  : general
                    ? 'All files searches across your enabled Prowlarr indexers.'
                    : 'Add or enable sources to see more results. Upstream filters still apply.'}
              </p>
              <button onClick={rows.length ? () => set(baseFilters) : setup}>
                {rows.length ? (
                  <>
                    <RotateCw />
                    Reset filters
                  </>
                ) : (
                  <>
                    <Plus />
                    Manage sources
                  </>
                )}
              </button>
            </div>
          )
        )}
      </div>
    </div>
  )
}
