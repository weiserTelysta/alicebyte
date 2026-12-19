// Next's automatic not-found file cannot carry our standalone bilingual fallback.
// Promote the dedicated static route after the export and remove its temporary URL.
import { access, readFile, rm, writeFile } from 'node:fs/promises'

const source = 'out/site-404.html'
await access(source)
const html = await readFile(source, 'utf8')
for (const marker of [
  'qq-nervous',
  '这条小径暂时没有通向任何地方。',
  'This path does not lead anywhere yet.',
  'noindex',
])
  if (!html.includes(marker)) throw new Error('Fallback 404 is missing ' + marker)

await writeFile('out/404.html', html)
await rm('out/site-404.html')
await rm('out/site-404.txt', { force: true })
await rm('out/site-404', { recursive: true, force: true })
