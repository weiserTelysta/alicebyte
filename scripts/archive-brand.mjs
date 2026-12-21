// Produce a reviewable, versioned set of production marks. Upload only on explicit request.
import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
const names = [
  'brand/AliceByte_Emblem_Color.svg',
  'brand/aster.svg',
  ...['Color', 'White'].flatMap((tone) =>
    ['Horizontal', 'Wordmark'].map((mark) => 'brand/AliceByte_' + mark + '_' + tone + '.svg')
  ),
  'aster-tab-v2.svg',
  'aster-tab-v2.ico',
  'aster-tab-v2.png',
  'apple-touch-icon.png',
]
const files = await Promise.all(names.map(async (name) => [name, await readFile('public/' + name)]))
const manifest =
  files
    .map(([name, bytes]) => createHash('sha256').update(bytes).digest('hex') + '  ' + name)
    .join('\n') + '\n'
const version = createHash('sha256').update(manifest).digest('hex').slice(0, 16)
const root = '.wrangler/brand/' + version + '/'
const bucket = process.env.ALICEBYTE_BRAND_BUCKET
if (process.argv.includes('--upload') && !bucket) throw new Error('Set ALICEBYTE_BRAND_BUCKET')
await mkdir(root + 'brand', { recursive: true })
for (const [name, data] of [...files, ['SHA256SUMS', manifest]]) {
  await writeFile(root + name, data)
  if (process.argv.includes('--upload'))
    execFileSync(
      'node_modules/.bin/wrangler',
      [
        'r2',
        'object',
        'put',
        bucket + '/alicebyte/' + version + '/' + name,
        '--file',
        root + name,
        '--remote',
      ],
      { stdio: 'inherit' }
    )
}
console.log(root)
