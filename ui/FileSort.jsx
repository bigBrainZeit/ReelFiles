import React from 'react'
import { ChevronDown, ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'

export function SortHeader({ sort, order, field, children }) {
  const active = sort.key === field
  return (
    <th aria-sort={active ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
      <button onClick={() => order({ key: field, asc: active ? !sort.asc : field === 'file' })}>
        {children}
        {active ? sort.asc ? <ArrowUp /> : <ArrowDown /> : <ArrowUpDown />}
      </button>
    </th>
  )
}

export function FileSort({ sort, order }) {
  return (
    <label className="sort">
      <ArrowUpDown />
      <select
        aria-label="Sort files"
        value={sort.key ? sort.key + (sort.asc ? '+' : '-') : ''}
        onChange={(e) => order({ key: e.target.value.slice(0, -1), asc: e.target.value.endsWith('+') })}
      >
        <option value="quality-">Quality ↓</option>
        <option value="">Source order</option>
        <option value="resolution-">Resolution ↓</option>
        <option value="resolution+">Resolution ↑</option>
        <option value="bytes-">Size ↓</option>
        <option value="bytes+">Size ↑</option>
        <option value="file+">Name A–Z</option>
        <option value="file-">Name Z–A</option>
        <option value="source+">Source</option>
        <option value="bitrate-">Bitrate ↓</option>
        <option value="duration-">Duration ↓</option>
        <option value="seeders-">Seeders ↓</option>
      </select>
      <ChevronDown />
    </label>
  )
}
