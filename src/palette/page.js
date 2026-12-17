import { english } from '../shared/site.js'
import { palettes } from './colors.js'
import { formatValue, contrast, serialize } from './values.js'

const find = (selector) => document.querySelector(selector)
const fg = find('#fg')
const bg = find('#bg')
const message = find('#notice')
const downloads = find('#downloads')
const save = find('#save')
const tabButtons = []
let palette
let format = 'HEX'
let timer

async function copy(value) {
  try {
    await navigator.clipboard.writeText(value)
  } catch {
    window.prompt(english() ? 'Copy color' : '复制色值', value)
    return
  }
  message.textContent = (english() ? 'Copied ' : '已复制 ') + value
  message.classList.add('show')
  clearTimeout(timer)
  timer = setTimeout(() => message.classList.remove('show'), 1800)
}

function download(format) {
  const data = serialize(palette, format)
  const blob = new Blob([data], { type: format === 'css' ? 'text/css' : 'application/json' })
  const link = document.createElement('a')
  link.download = 'alicebyte-' + palette.id + '.' + format
  link.href = URL.createObjectURL(blob)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function toggleExport(open) {
  downloads.hidden = !open
  save.setAttribute('aria-expanded', String(open))
}
save.onclick = () => toggleExport(downloads.hidden)
downloads.onclick = (e) => {
  const button = e.target.closest('button')
  if (!button) return
  download(button.dataset.format)
  toggleExport(false)
  save.focus()
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('.export')) toggleExport(false)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !downloads.hidden) {
    toggleExport(false)
    save.focus()
  }
})
document.addEventListener('focusin', (e) => {
  if (!e.target.closest('.export')) toggleExport(false)
})

function renderTiles() {
  const tiles = find('.tiles')
  tiles.replaceChildren()
  palette.colors.forEach(([name, zh, hex], i) => {
    const value = formatValue(hex, format)
    const tile = document.createElement('button')
    tile.className = 'tile'
    tile.ariaLabel = (english() ? 'Copy ' + name : '复制' + zh) + ' ' + value
    tile.style.setProperty('--paint', '#' + hex)
    tile.style.setProperty('--delay', i * 17 + 'ms')
    tile.innerHTML =
      '<span class="paint"><svg class="icon" viewBox="0 0 24 24"><rect x="9" y="9" width="12" height="12" rx="3"/><path d="M15 5.7A2.7 2.7 0 0 0 12.3 3H6a3 3 0 0 0-3 3v6.3A2.7 2.7 0 0 0 5.7 15"/></svg></span><b></b><code></code>'
    tile.querySelector('b').textContent = name
    tile.querySelector('code').textContent = value
    tile.onclick = () => copy(value)
    tiles.append(tile)
  })
}

function preview() {
  const ratio = contrast(fg.value, bg.value)
  const sample = find('.sample')
  sample.style.color = '#' + fg.value
  sample.style.backgroundColor = '#' + bg.value
  find('.ratio strong').textContent = ratio.toFixed(2) + ' : 1'
  const passes = ['对比度偏低', '仅大字 AA', '正文 AA', '正文 AAA']
  const labels = english() ? ['Low contrast', 'Large text AA', 'Text AA', 'Text AAA'] : passes
  find('#readability').textContent =
    labels[Number(ratio >= 3) + Number(ratio >= 4.5) + Number(ratio >= 7)]
}
fg.onchange = bg.onchange = preview
find('#swap').onclick = () => {
  const temp = fg.value
  fg.value = bg.value
  bg.value = temp
  preview()
}

function showPalette() {
  palette = palettes.find((item) => item.id === location.hash.slice(1)) || palettes[0]
  tabButtons.forEach((button, i) => {
    button.setAttribute('aria-pressed', String(palette === palettes[i]))
    button.textContent = english() ? palettes[i].title : palettes[i].zh + ' ' + palettes[i].title
  })
  renderTiles()
  for (const select of [fg, bg]) {
    select.replaceChildren(
      ...palette.colors.map(([name, zh, hex]) => new Option(english() ? name : zh, hex))
    )
  }
  bg.selectedIndex = 3
  preview()
}

for (const item of palettes) {
  const button = document.createElement('button')
  button.style.setProperty('--chip', '#' + item.colors[5][2])
  button.onclick = () => {
    location.hash = item.id
  }
  find('.tabs').append(button)
  tabButtons.push(button)
}
for (const button of document.querySelectorAll('.formats button')) {
  button.onclick = () => {
    if (format === button.textContent) return
    find('.formats [aria-pressed="true"]').setAttribute('aria-pressed', 'false')
    button.setAttribute('aria-pressed', 'true')
    format = button.textContent
    renderTiles()
  }
}
addEventListener('hashchange', showPalette)
document.addEventListener('langchange', () => {
  const pair = [fg.value, bg.value]
  showPalette()
  fg.value = pair[0]
  bg.value = pair[1]
  preview()
})
showPalette()
