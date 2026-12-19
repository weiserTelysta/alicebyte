// Favorites and installed shortcuts use Alice. Browser tabs use the Aster mark.
import sharp from 'sharp'
import { readFile, writeFile } from 'node:fs/promises'
const source = 'public/brand/AliceByte_Emblem_Color.svg'
const porcelain = '#FCF7EF'

async function portrait(size, coverage) {
  const side = Math.round(size * coverage)
  const image = await sharp(source, { density: 192 })
    .resize(side, side, { fit: 'contain', background: 'transparent' })
    .png()
    .toBuffer()
  return sharp({ create: { width: size, height: size, channels: 3, background: porcelain } })
    .composite([{ input: image, gravity: 'centre' }])
    .removeAlpha()
    .png()
    .toBuffer()
}

// Leave corner clipping to the OS. The maskable variant has extra safe space.
for (const [name, size, coverage] of [
  ['apple-touch-icon', 180, 0.94],
  ['alice-192', 192, 0.94],
  ['alice-512', 512, 0.94],
  ['alice-maskable', 512, 0.76],
]) {
  await writeFile('public/' + name + '.png', await portrait(size, coverage))
}

// The tab mark gets a porcelain plate so the blue aster survives dark tab bars.
// Keep the version in the filenames; the v1 assets are transparent and remain
// only so older pages can finish loading from their previous cache entries.
const aster = (await readFile('public/brand/aster.svg', 'utf8'))
  .replace(/^<\?xml[^>]*\?>\s*/, '')
  .replace(/^<svg[^>]*>\s*/, '')
  .replace(/<\/svg>\s*$/, '')
const tabSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">' +
  '<title>AliceByte Aster</title>' +
  '<rect x="4" y="4" width="92" height="92" rx="23" fill="#FCF7EF" stroke="#19385E" stroke-opacity=".2" stroke-width="2.5"/>' +
  '<svg x="10" y="10" width="80" height="80" viewBox="0 0 100 100">' +
  aster +
  '</svg></svg>'
await writeFile('public/aster-tab-v2.svg', tabSvg)

// A standard ICO header followed by a directory of embedded PNGs.
const sizes = [16, 32, 48]
const images = await Promise.all(
  sizes.map((size) => sharp(Buffer.from(tabSvg), { density: 384 }).resize(size, size).png().toBuffer())
)
const directory = Buffer.alloc(6 + 16 * images.length)
directory.writeUInt16LE(1, 2)
directory.writeUInt16LE(images.length, 4)
let offset = directory.length
for (const [index, image] of images.entries()) {
  const start = 6 + index * 16
  directory[start] = directory[start + 1] = sizes[index]
  directory.writeUInt16LE(1, start + 4)
  directory.writeUInt16LE(32, start + 6)
  directory.writeUInt32LE(image.length, start + 8)
  directory.writeUInt32LE(offset, start + 12)
  offset += image.length
}
await writeFile('public/favicon.ico', Buffer.concat([directory, ...images]))
await writeFile('public/favicon-32.png', images[1])
await writeFile('public/aster-tab-v2.ico', Buffer.concat([directory, ...images]))
await writeFile('public/aster-tab-v2.png', images[1])
