import { chineseFontURL } from './scripts/google-fonts.js'
import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const partial = (name) => readFileSync(resolve('src/shared', name + '.html'), 'utf8')

export default defineConfig({
  appType: 'mpa',
  plugins: [
    {
      name: 'site-shell',
      transformIndexHtml: {
        order: 'pre',
        handler: (html) => {
          const shell = html.replace(/<!-- include (head|header|footer) -->/g, (_, name) => partial(name))
          return shell.replace('__CHINESE_FONT__', () => chineseFontURL(shell))
        },
      },
    },
  ],
  build: {
    rollupOptions: { input: { home: resolve('index.html'), color: resolve('color.html') } },
  },
})
