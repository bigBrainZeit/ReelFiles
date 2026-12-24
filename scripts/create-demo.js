import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'vite'

export async function createDemo(title) {
  const [{ output }] = await build({
    configFile: false,
    envFile: false,
    publicDir: false,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
    build: {
      write: false,
      lib: { entry: 'scripts/demo.jsx', formats: ['iife'], name: 'ReelFilesDemo' },
    },
  })
  const code = output.find((file) => file.type === 'chunk' && file.isEntry).code
  const css = output.find((file) => file.fileName.endsWith('.css')).source
  const text = title.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src data:; style-src 'unsafe-inline'; font-src data:">
<title>ReelFiles · Offline demo</title>
<style>${css}</style>
</head>
<body>
<div id="root">${text}</div>
<script src="data:text/javascript;base64,${Buffer.from(code).toString('base64')}"></script>
</body>
</html>`
}

if (import.meta.main) {
  const html = await createDemo(process.argv.slice(2).join(' ').trim() || 'Sample Movie')
  await mkdir('demo-local', { recursive: true })
  const path = resolve('demo-local', 'ReelFiles.html')
  await writeFile(path, html)
  console.log('Double-click to open the offline demo in your browser\n' + path)
}
