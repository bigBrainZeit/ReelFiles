import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { delimiter, isAbsolute, join } from 'node:path'
import { Problem } from './http.js'

export async function launchPlayer(name, url) {
  const title = name === 'vlc' ? 'VLC' : 'mpv'
  const windows = process.platform === 'win32'
  const mac = process.platform === 'darwin'
  const paths = (process.env.PATH || '').split(delimiter).filter(isAbsolute)
  const commands = paths.map((dir) => join(dir, name + (windows ? '.exe' : '')))
  if (windows) {
    for (const dir of [
      process.env.ProgramFiles,
      process.env['ProgramFiles(x86)'],
      process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs'),
    ].filter(Boolean))
      commands.unshift(join(dir, name === 'vlc' ? 'VideoLAN/VLC/vlc.exe' : 'mpv/mpv.exe'))
  }
  if (mac) commands.unshift('/opt/homebrew/bin/' + name, '/usr/local/bin/' + name)
  const executable = commands.find((file) => existsSync(file))
  const failure = new Problem(
    'Could not open ' + title + '. Install it in the standard location or add it to PATH.',
  )
  if (!executable && !mac) throw failure
  try {
    const child = spawn(executable || '/usr/bin/open', executable ? [url] : ['-a', title, url], {
      stdio: 'ignore',
      detached: true,
      windowsHide: true,
    })
    if (!executable) {
      const [code] = await once(child, 'exit')
      if (code !== 0) throw failure
    } else {
      await once(child, 'spawn')
      child.unref()
    }
  } catch {
    throw failure
  }
}
