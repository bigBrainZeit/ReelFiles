export function fileKey(row) {
  if (!row.hash) return
  if (row.fileIdx != null) return row.hash + ':' + row.fileIdx
  if (row.exactBytes && /\.[a-z0-9]{2,5}$/i.test(row.file))
    return row.hash + ':' + row.exactBytes + ':' + row.file
}

export function withFileInfo(row, files, source = 'StremThru') {
  if (!files?.length || row.evidence === 'inspected') return row
  const basename = (path) => path.split(/[\\/]/).at(-1)
  const name = basename(row.file)
  const candidates = files.filter(
    (f) =>
      (name === row.file ? basename(f.file) === name : f.file === row.file) &&
      (!row.exactBytes || f.bytes === row.exactBytes),
  )
  if (candidates.length !== 1) return row
  const { media, bytes } = candidates[0]
  const sized = bytes > 0 && !row.exactBytes ? { ...row, bytes, exactBytes: bytes } : row
  if (!media) return sized
  return {
    ...sized,
    ...media,
    infoSource: source,
    evidence: (media.subs || row.subs).some((t) => t.lang) ? 'reported' : 'unknown',
  }
}
