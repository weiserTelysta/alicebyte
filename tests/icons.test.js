import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import sharp from 'sharp'

test('Tab icons are a porcelain-backed, versioned Aster badge', async () => {
  const svg = await readFile('public/aster-tab-v2.svg', 'utf8')
  assert.match(svg, /<rect[^>]+fill="#FCF7EF"/)
  assert.match(svg, /<rect[^>]+rx="23"/)
  const metadata = await sharp('public/aster-tab-v2.png').metadata()
  assert.equal(metadata.width, 32)
  assert.equal(metadata.height, 32)
  const { data, info } = await sharp('public/aster-tab-v2.png')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const alphaAt = (x, y) => data[(y * info.width + x) * 4 + 3]
  assert.equal(alphaAt(16, 2), 255, 'the top of the badge must carry the porcelain plate')
  assert.equal(alphaAt(2, 16), 255, 'the left of the badge must carry the porcelain plate')
  assert.equal(alphaAt(0, 0), 0, 'the outer corner stays rounded rather than becoming a square')
  const ico = await readFile('public/aster-tab-v2.ico')
  assert.equal(ico.readUInt16LE(2), 1, 'ICO directory type')
  assert.equal(ico.readUInt16LE(4), 3, 'ICO icon count')
})
