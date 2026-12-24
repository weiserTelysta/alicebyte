import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, rm } from 'node:fs/promises'

execFileSync(process.execPath, ['--check', 'console-client/console.js'], { stdio: 'inherit' })
await rm('.assets', { recursive: true, force: true })
await mkdir('.assets', { recursive: true })
for (const file of ['index.html', 'console.css', 'console.js']) {
  await copyFile(`console-client/${file}`, `.assets/${file}`)
}
console.log('Built isolated /alicebyte-console static assets into workers/api/.assets')
