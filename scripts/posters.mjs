// Regenerate fallback artwork from the actual shader without running a separate dev server.
import { webkit } from 'playwright'
import { createServer } from 'vite'
import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { palettes } from '../src/palette/colors.js'

const server = await createServer({
  configFile: false,
  appType: 'mpa',
  server: { host: '127.0.0.1', port: 0 },
})
let browser
try {
  await server.listen()
  browser = await webkit.launch()
  const page = await browser.newPage({ viewport: { width: 1800, height: 1800 }, reducedMotion: 'reduce' })
  await page.goto(new URL('scripts/posters.html', server.resolvedUrls.local[0]).href)
  await page.evaluate(async () => {
    const { createRenderer } = await import('/src/sculpture/renderer.js')
    const canvas = document.createElement('canvas')
    document.body.replaceChildren(canvas)
    document.head.replaceChildren()
    document.body.style.margin = '0'
    document.documentElement.style.background = 'transparent'
    window.scene = createRenderer(canvas)
    window.scene.resize(innerWidth)
  })
  for (const [index, palette] of palettes.entries()) {
    const weights = palettes.map((_, i) => Number(i === index))
    await page.evaluate((values) => window.scene.draw([-0.1, 0.09, 0.04], values, 0), weights)
    const image = await page.screenshot({ omitBackground: true })
    const output = await sharp(image).resize(1024).webp({ quality: 88 }).toBuffer()
    const stats = await sharp(output).stats()
    if (stats.isOpaque || stats.channels[3]?.max !== 255) throw Error('Invalid poster alpha')
    await writeFile('public/art/' + palette.id + '.webp', output)
  }
} finally {
  await browser?.close()
  await server.close()
}
