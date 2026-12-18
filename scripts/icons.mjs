// Favorites and installed shortcuts use Alice. Browser tabs use the Aster mark.
import sharp from 'sharp'
import { copyFile, writeFile } from 'node:fs/promises'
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

// A standard ICO header followed by a directory of embedded PNGs.
const sizes = [16, 32, 48]
const images = await Promise.all(
  sizes.map((size) =>
    sharp('public/brand/aster.svg', { density: 288 }).resize(size, size).png().toBuffer()
  )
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

// Keep legacy URLs working. Give explicit tab icons a separate cache identity.
for (const [sourcePath, ext] of [
  ['brand/aster.svg', 'svg'],
  ['favicon-32.png', 'png'],
  ['favicon.ico', 'ico'],
]) {
  await copyFile('public/' + sourcePath, 'public/aster-tab-v1.' + ext)
}
