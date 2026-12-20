import { packager } from '@electron/packager'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import pkg from '../package.json' with { type: 'json' }

const portable = process.argv.includes('--windows-portable')
using staging = portable ? mkdtempDisposableSync(join(tmpdir(), 'reelfiles-')) : null
const paths = await packager({
  dir: '.',
  out: staging?.path ?? 'release',
  ...(portable ? { platform: 'win32', arch: 'x64' } : {}),
  overwrite: true,
  asar: true,
  appBundleId: 'dev.maxvagner.reelfiles',
  appCategoryType: 'public.app-category.entertainment',
  icon: 'assets/ReelFiles',
  download: { cacheRoot: process.env.ELECTRON_CACHE },
  ignore: [/^\/(?!(?:src|dist|node_modules)(?:\/|$)|package\.json$)/, /^\/node_modules\/\./],
})
if (portable) {
  mkdirSync('release', { recursive: true })
  const define = process.platform === 'win32' ? '/D' : '-D'
  execFileSync(
    'makensis',
    [define + 'APP_DIR=' + resolve(paths[0]), define + 'VERSION=' + pkg.version, 'scripts/portable.nsi'],
    { stdio: 'inherit' },
  )
} else {
  if (process.platform === 'darwin') {
    const bundle = join(paths[0], 'ReelFiles.app')
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle], { stdio: 'inherit' })
    execFileSync('codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' })
  }
  console.log('Packaged ReelFiles in ' + paths.join(', '))
}
