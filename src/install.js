import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { lstat, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { Problem } from './http.js'
import { downloadUpdate } from './releases.js'

const run = promisify(execFile)

export function installTarget(platform, executable, portable) {
  if (platform === 'darwin-arm64') {
    const bundle = resolve(executable, '../../..')
    if (basename(bundle) === 'ReelFiles.app' && executable === join(bundle, 'Contents', 'MacOS', 'ReelFiles'))
      return bundle
  }
  if (
    platform === 'win32-x64' &&
    portable &&
    isAbsolute(portable) &&
    /\.exe$/i.test(portable) &&
    portable !== executable
  )
    return portable
  throw new Problem('Use ReelFiles.app on Apple silicon or launch the portable Windows x64 executable.')
}

export async function unpackMac(archive, folder, version) {
  await run('/usr/bin/ditto', ['-x', '-k', archive, folder])
  const bundle = join(folder, 'ReelFiles.app')
  if (!(await lstat(bundle)).isDirectory()) throw new Problem('Missing ReelFiles.app in the release.')
  const read = async (field) =>
    (
      await run('/usr/bin/plutil', [
        '-extract',
        field,
        'raw',
        '-o',
        '-',
        join(bundle, 'Contents', 'Info.plist'),
      ])
    ).stdout.trim()
  if (
    (await read('CFBundleIdentifier')) !== 'dev.maxvagner.reelfiles' ||
    (await read('CFBundleShortVersionString')) !== version
  )
    throw new Problem('The Mac app identity or version does not match the release.')
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle])
  return bundle
}

export function pendingStart(
  app,
  platform = process.platform + '-' + process.arch,
  executable = process.execPath,
  env = process.env,
) {
  const { RF_STAGE: stage, RF_VERSION: version, RF_TARGET: target } = env
  if (
    !stage ||
    !app.isPackaged ||
    version !== app.getVersion() ||
    !/^\.reelfiles-update-[a-zA-Z0-9]+$/.test(basename(stage)) ||
    dirname(stage) !== dirname(target || '') ||
    installTarget(platform, executable, env.REELFILES_PORTABLE) !== target
  )
    return
  const timer = setTimeout(() => app.exit(1), 45000)
  timer.unref()
  return async () => {
    const previous = join(stage, platform === 'win32-x64' ? 'Previous.exe' : 'Previous.app')
    await lstat(previous)
    await writeFile(join(stage, 'ready'), version, { flag: 'wx', mode: 0o600 })
    clearTimeout(timer)
  }
}

const macSwap = `
set -eu
old="$RF_STAGE/Previous.app"
echo ready
n=0
while kill -0 "$RF_PARENT" 2>/dev/null; do
  n=$((n + 1))
  [ "$n" -lt 600 ] || exit 1
  sleep 0.1
done
if ! /bin/mv "$RF_TARGET" "$old"; then
  /usr/bin/open "$RF_TARGET"
  exit 1
fi
if /bin/mv "$RF_NEW" "$RF_TARGET"; then
  "$RF_TARGET/Contents/MacOS/ReelFiles" </dev/null >/dev/null 2>&1 &
  child=$!
  n=0
  while kill -0 "$child" 2>/dev/null; do
    if [ -f "$RF_STAGE/ready" ]; then
      /bin/rm -rf "$RF_STAGE"
      exit 0
    fi
    n=$((n + 1))
    if [ "$n" -gt 650 ]; then
      kill -TERM "$child" 2>/dev/null || true
      break
    fi
    sleep 0.1
  done
  wait "$child" || true
  /bin/mv "$RF_TARGET" "$RF_NEW"
fi
/bin/mv "$old" "$RF_TARGET"
/usr/bin/open "$RF_TARGET"
`

const windowsSwap = `
$ErrorActionPreference = 'Stop'
$target = $env:RF_TARGET
$next = $env:RF_NEW
$backup = Join-Path $env:RF_STAGE 'Previous.exe'
$launcher = Get-Process -Id ([int]$env:RF_PARENT)
if ($launcher.Path -ne $target -or $launcher.MainModule.FileVersionInfo.ProductName -ne 'ReelFiles') { throw 'Launcher mismatch' }
$info = [Diagnostics.FileVersionInfo]::GetVersionInfo($next)
if ($info.ProductName -ne 'ReelFiles' -or $info.ProductVersion -ne $env:RF_VERSION) { throw 'Release mismatch' }
[Console]::WriteLine('ready')
if (!$launcher.WaitForExit(60000)) { exit 1 }
try {
  [IO.File]::Move($target, $backup)
  [IO.File]::Move($next, $target)
  $candidate = Start-Process -FilePath $target -PassThru
  $marker = Join-Path $env:RF_STAGE 'ready'
  $deadline = [DateTime]::UtcNow.AddMinutes(3)
  while (!(Test-Path -LiteralPath $marker)) {
    if ($candidate.WaitForExit(250)) { throw 'New version failed to start' }
    if ([DateTime]::UtcNow -gt $deadline) { exit 1 }
  }
} catch {
  if ([IO.File]::Exists($backup)) {
    if ([IO.File]::Exists($target)) { [IO.File]::Move($target, $next) }
    [IO.File]::Move($backup, $target)
  }
  $env:RF_STAGE = $null
  Start-Process -FilePath $target
  exit 1
}
Remove-Item -LiteralPath $env:RF_STAGE -Recurse -Force
`

function startHelper(mac, target, stage, next, version) {
  const command = mac
    ? '/bin/sh'
    : join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const args = mac ? ['-c', macSwap] : ['-NoProfile', '-NonInteractive', '-Command', windowsSwap]
  const child = spawn(command, args, {
    cwd: dirname(target),
    env: {
      ...process.env,
      RF_STAGE: stage,
      RF_TARGET: target,
      RF_NEW: next,
      RF_VERSION: version,
      RF_PARENT: String(mac ? process.pid : process.ppid),
    },
    detached: true,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  return new Promise((resolve, reject) => {
    const failed = () => {
      clearTimeout(timer)
      child.kill()
      reject(
        new Problem('The update helper could not verify the app or start. Your installed copy is unchanged.'),
      )
    }
    const timer = setTimeout(failed, 15000)
    child.once('error', failed)
    child.once('exit', failed)
    let text = ''
    child.stdout.on('data', (data) => {
      text += data
      if (text.trim() !== 'ready') return
      clearTimeout(timer)
      child.removeListener('exit', failed)
      child.stdout.destroy()
      child.unref()
      resolve(child)
    })
  })
}

export async function prepareUpdate(token, update, platform, target) {
  const mac = platform === 'darwin-arm64'
  let stage
  try {
    const current = await lstat(target)
    if (mac ? !current.isDirectory() : !current.isFile()) throw new Problem('Cannot replace this location.')
    stage = await mkdtemp(join(dirname(target), '.reelfiles-update-'))
    const archive = join(stage, update.name)
    await downloadUpdate(token, update, archive)
    const next = mac ? await unpackMac(archive, stage, update.version) : archive
    const helper = await startHelper(mac, target, stage, next, update.version)
    return async () => {
      helper.kill()
      await rm(stage, { recursive: true, force: true })
    }
  } catch (e) {
    if (stage) await rm(stage, { recursive: true, force: true }).catch(() => {})
    if (e instanceof Problem) throw e
    throw new Problem(
      'Could not prepare the update. Check your connection, free space and write access to the app folder.',
    )
  }
}
