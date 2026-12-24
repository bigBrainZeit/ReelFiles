import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import pkg from '../package.json' with { type: 'json' }

const portable = process.argv.includes('--windows-portable')
const sign = process.env.SIGN_DESKTOP === 'true'
function signWindows(path) {
  if (!sign) return
  execFileSync('pwsh', ['-NoProfile', '-NonInteractive', '-File', 'scripts/sign.ps1', resolve(path)], {
    stdio: 'inherit',
  })
}
if (
  sign &&
  !portable &&
  (!process.env.MAC_IDENTITY ||
    !process.env.APPLE_ID ||
    !process.env.APPLE_PASSWORD ||
    !process.env.APPLE_TEAM_ID)
)
  throw Error('Missing Developer ID or notarization configuration.')
using staging = portable ? mkdtempDisposableSync(join(tmpdir(), 'reelfiles-')) : null
const paths = await packager({
  dir: '.',
  out: staging?.path ?? 'release',
  ...(portable ? { platform: 'win32', arch: 'x64' } : {}),
  ...(sign &&
    !portable && {
      osxSign: { identity: process.env.MAC_IDENTITY, hardenedRuntime: true, continueOnError: false },
      osxNotarize: {
        appleId: process.env.APPLE_ID,
        appleIdPassword: process.env.APPLE_PASSWORD,
        teamId: process.env.APPLE_TEAM_ID,
      },
    }),
  overwrite: true,
  asar: true,
  appBundleId: 'dev.maxvagner.reelfiles',
  appCategoryType: 'public.app-category.entertainment',
  icon: 'assets/ReelFiles',
  download: { cacheRoot: process.env.ELECTRON_CACHE },
  ignore: [/^\/(?!(?:src|dist|node_modules)(?:\/|$)|package\.json$)/, /^\/node_modules\/\./],
})
if (portable) {
  signWindows(join(paths[0], 'ReelFiles.exe'))
  mkdirSync('release', { recursive: true })
  const define = process.platform === 'win32' ? '/D' : '-D'
  execFileSync(
    'makensis',
    [define + 'APP_DIR=' + resolve(paths[0]), define + 'VERSION=' + pkg.version, 'scripts/portable.nsi'],
    { stdio: 'inherit' },
  )
  signWindows('release/ReelFiles-Portable-x64.exe')
} else {
  if (process.platform === 'darwin') {
    const bundle = join(paths[0], 'ReelFiles.app')
    if (sign) execFileSync('xcrun', ['stapler', 'validate', bundle], { stdio: 'inherit' })
    else execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' })
    execFileSync('codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' })
  }
  console.log('Packaged ReelFiles in ' + paths.join(', '))
}
