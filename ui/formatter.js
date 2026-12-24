export const formatter = `Embedded subtitles: {stream.subtitles::join(', ')}
Non-forced tracks: {stream.subtitleTracks::where('!forced')::pluck('lang')::join(', ')}
Forced tracks: {stream.subtitleTracks::where('forced')::pluck('lang')::join(', ')}
Audio tracks: {stream.audioTracks::pluck('lang')::join(', ')}
Info hash: {stream.infoHash}
Debrid cache: {service.id} {service.cached["Cached"||"Uncached"||"Unknown"]}
Media filename: {stream.filename}
Folder name: {stream.folderName}
Folder bytes: {stream.folderSize}
File bytes: {stream.size}
Duration seconds: {stream.duration}
Bitrate bps: {stream.bitrate}
Container: {stream.container}
Video codec: {stream.encode}
Source quality: {stream.quality}
Video resolution: {stream.resolution}
Visual tags: {stream.visualTags::join(', ')}
Audio formats: {stream.audioTags::join(', ')}
Channel layout: {stream.audioChannels::join(', ')}
Release group: {stream.releaseGroup}
Media info source: {stream.mediaInfoSource}`
