import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import { basename, resolve } from 'node:path'
import { chineseFontURL } from './scripts/google-fonts.js'
import { pages } from './src/shared/pages.js'
import { palettes } from './src/palette/colors.js'
import { getRoles, serializeRoles } from './src/palette/roles.js'
import { renderCatalog } from './src/products/catalog.js'

function navigation(file) {
  return pages
    .map((page) => {
      const active = file === resolve(page.file + '.html') ? ' aria-current="page"' : ''
      return `<a href="${page.path}"${active} data-en="${page.en}">${page.zh}</a>`
    })
    .join('\n')
}

// Inline the same four fixed themes used by the color tool and the chooser.
const themes = palettes
  .map(({ id }) =>
    serializeRoles(getRoles(id), 'css').replace(':root', ':root[data-palette="' + id + '"]')
  )
  .join('')
const modes = Object.fromEntries(palettes.map(({ id, mode }) => [id, mode]))

function renderPage(html, { filename }) {
  const shell = html
    .replace(/<!-- include (head|header|footer) -->/g, (_, name) =>
      readFileSync(resolve('src/shared', name + '.html'), 'utf8')
    )
    .replace('<!-- navigation -->', () => navigation(filename))
    .replace('<!-- catalog -->', () => renderCatalog())
    .replace('<html lang="zh-CN">', '<html lang="zh-CN" data-theme="light" data-palette="aster">')
    .replace('<!-- themes -->', () => '<style>' + themes + '</style>')
    .replace('__PALETTE_MODES__', () => JSON.stringify(modes))
  return shell.replace('__CHINESE_FONT__', () => chineseFontURL(shell, basename(filename, '.html')))
}

export default defineConfig({
  appType: 'mpa',
  plugins: [{ name: 'site-shell', transformIndexHtml: { order: 'pre', handler: renderPage } }],
  build: {
    rollupOptions: {
      input: Object.fromEntries(pages.map(({ file }) => [file, resolve(file + '.html')])),
    },
  },
})
