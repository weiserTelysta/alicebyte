// Generate the four text-free Open Graph cards from the approved brand assets.
import sharp from 'sharp'
import { readFile, writeFile } from 'node:fs/promises'

const W = 1200
const H = 630
const colors = {
  porcelain: '#FCF7EF',
  midnight: '#19385E',
  blue: '#809BCB',
  champagne: '#FFD29A',
  ink: '#19385E',
}

function backdrop(kind) {
  const light = kind === 'home' || kind === 'about' || kind === 'color'
  const base = light ? colors.porcelain : colors.midnight
  const accent = kind === 'color' ? colors.champagne : colors.blue
  const glow = kind === 'about' ? '#EBC8C0' : kind === 'color' ? '#F2D5A4' : colors.blue
  const decorative =
    kind === 'color'
      ? Array.from({ length: 4 }, (_, i) => {
          const fills = ['#19385E', '#809BCB', '#FFD29A', '#F1BCCA']
          return `<rect x="${770 + i * 76}" y="464" width="58" height="58" rx="15" fill="${fills[i]}" transform="rotate(${i % 2 ? 5 : -4} ${799 + i * 76} 493)"/>`
        }).join('')
      : ''
  const star =
    kind === 'home' || kind === 'about'
      ? `<g transform="translate(925 118) rotate(14)" fill="${accent}" opacity=".42"><path d="M0-76C10-25 25-10 76 0 25 10 10 25 0 76-10 25-25 10-76 0-25-10-10-25 0-76Z"/></g>`
      : ''
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
      <defs>
        <radialGradient id="g" cx="83%" cy="25%" r="76%">
          <stop offset="0" stop-color="${glow}" stop-opacity=".68"/>
          <stop offset=".6" stop-color="${glow}" stop-opacity=".17"/>
          <stop offset="1" stop-color="${base}" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="line" x1="0" x2="1">
          <stop stop-color="${accent}" stop-opacity=".14"/>
          <stop offset="1" stop-color="${accent}" stop-opacity=".55"/>
        </linearGradient>
      </defs>
      <rect width="${W}" height="${H}" fill="${base}"/>
      <rect width="${W}" height="${H}" fill="url(#g)"/>
      <circle cx="1040" cy="118" r="252" fill="none" stroke="url(#line)" stroke-width="2"/>
      <circle cx="1040" cy="118" r="186" fill="none" stroke="url(#line)" stroke-width="1.5"/>
      <path d="M0 532H1200" stroke="${accent}" stroke-opacity=".3"/>
      ${star}
      ${decorative}
    </svg>`
  )
}

const mark = await sharp('public/brand/AliceByte_Horizontal_Color.svg', { density: 192 })
  .resize({ width: 840 })
  .png()
  .toBuffer()
const markLight = await sharp('public/brand/AliceByte_Horizontal_White.svg', { density: 192 })
  .resize({ width: 840 })
  .png()
  .toBuffer()

for (const kind of ['home', 'products', 'color', 'about']) {
  const layer = kind === 'products' ? markLight : mark
  const rendered = await sharp(backdrop(kind))
    .composite([{ input: layer, left: 180, top: 208 }])
    .png({ compressionLevel: 9 })
    .toBuffer()
  await writeFile('public/og/' + kind + '.png', rendered)
}
