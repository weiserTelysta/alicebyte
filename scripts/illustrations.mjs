// Rebuild responsive fallback artwork from the supplied source PNGs.
import sharp from 'sharp'
import { mkdir } from 'node:fs/promises'

const sources = [
  ['design/characters/Weiser-refuse-QQ-nervous.png', 'qq-nervous'],
  ['design/characters/Weiser-refuse-QQ-frown.png', 'qq-frown'],
]
const output = 'public/art/qq'
await mkdir(output, { recursive: true })

for (const [source, name] of sources) {
  for (const size of [512, 1024]) {
    const input = sharp(source).resize(size, size, { fit: 'contain' })
    await input
      .clone()
      .avif({ quality: 54 })
      .toFile(output + '/' + name + '-' + size + '.avif')
    await input
      .clone()
      .webp({ quality: 82 })
      .toFile(output + '/' + name + '-' + size + '.webp')
    await input
      .clone()
      .png({ compressionLevel: 9, palette: true })
      .toFile(output + '/' + name + '-' + size + '.png')
  }
}
