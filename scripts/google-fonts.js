import { readFileSync } from 'node:fs'

// Include only public, static copy. No visitor input goes to the font service.
export function chineseFontURL(shell) {
  const dynamicCopy = ['colors.js', 'page.js'].map((file) =>
    readFileSync(new URL('../src/palette/' + file, import.meta.url), 'utf8')
  )
  const chars = (shell + dynamicCopy.join('')).match(/[\p{Script=Han}，。、「」]/gu) ?? []
  const text = encodeURIComponent([...new Set(chars)].sort().join(''))
  const base = 'https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400..650&amp;display=swap'
  return text.length > 0 && text.length <= 1800 ? base + '&amp;text=' + text : base
}
