export function isVideo(file) {
  return /\.(?:mkv|mp4|avi|webm|mov|m4v|ts|m2ts|mpg|mpeg|wmv|flv|vob|ogm|3gp)$/i.test(file)
}

export function contents(files) {
  if (!files?.length) return
  const bytes = files.every((f) => f.bytes > 0) ? files.reduce((total, f) => total + f.bytes, 0) : undefined
  return { count: files.length, videos: files.filter((f) => isVideo(f.file)).length, bytes }
}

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
