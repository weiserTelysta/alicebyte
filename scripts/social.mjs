// Generate Open Graph cards from the approved brand assets.
import sharp from 'sharp'
import { writeFile } from 'node:fs/promises'

const W = 1200
const H = 630
const colors = {
  porcelain: '#FCF7EF',
  midnight: '#19385E',
  blue: '#809BCB',
  champagne: '#FFD29A',
  amber: '#F0A854',
  ink: '#19385E',
}

function backdrop(kind) {
  const light = kind === 'home' || kind === 'about' || kind === 'color'
  const base = light ? colors.porcelain : kind === 'cyber-amber' ? '#132440' : colors.midnight
  const accent = kind === 'color' ? colors.champagne : kind === 'cyber-amber' ? colors.amber : colors.blue
  const glow =
    kind === 'about'
      ? '#EBC8C0'
      : kind === 'color'
        ? '#F2D5A4'
        : kind === 'cyber-amber'
          ? '#F6B86C'
          : colors.blue
  const decorative =
    kind === 'color'
      ? Array.from({ length: 4 }, (_, i) => {
          const fills = ['#19385E', '#809BCB', '#FFD29A', '#F1BCCA']
          return `<rect x="${770 + i * 76}" y="464" width="58" height="58" rx="15" fill="${fills[i]}" transform="rotate(${i % 2 ? 5 : -4} ${799 + i * 76} 493)"/>`
        }).join('')
      : kind === 'cyber-amber'
        ? `<g stroke="#FFD29A" stroke-opacity=".42" fill="none">
            <line x1="150" y1="120" x2="290" y2="176" stroke-width="1.5"/>
            <line x1="290" y1="176" x2="420" y2="96" stroke-width="1.5"/>
            <line x1="890" y1="450" x2="1030" y2="510" stroke-width="1.5"/>
            <line x1="1030" y1="510" x2="1110" y2="395" stroke-width="1.5"/>
            <circle cx="150" cy="120" r="4" fill="#FFD29A"/>
            <circle cx="290" cy="176" r="5" fill="#809BCB"/>
            <circle cx="420" cy="96" r="4" fill="#FFD29A"/>
            <circle cx="890" cy="450" r="5" fill="#FFD29A"/>
            <circle cx="1030" cy="510" r="4" fill="#809BCB"/>
            <circle cx="1110" cy="395" r="4" fill="#FFD29A"/>
            <polygon points="1020,84 1094,132 1068,218 972,218 946,132" fill="#F0A854" fill-opacity=".18" stroke="#FFD29A" stroke-width="2"/>
          </g>`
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

for (const kind of ['home', 'products', 'color', 'about', 'cyber-amber']) {
  const layer = kind === 'products' || kind === 'cyber-amber' ? markLight : mark
  const rendered = await sharp(backdrop(kind))
    .composite([{ input: layer, left: 180, top: 208 }])
    .png({ compressionLevel: 9 })
    .toBuffer()
  await writeFile('public/og/' + kind + '.png', rendered)
}
