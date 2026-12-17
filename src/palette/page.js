import { english } from '../shared/site.js'
import { getPalette, setPalette } from '../shared/theme.js'
import { getRoles, serializeRoles } from './roles.js'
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
let view = 'roles'
let timer
const dark = () => document.documentElement.dataset.theme === 'dark'
const currentRoles = () => getRoles(palette.id, dark())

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
  const semantic = view === 'roles'
  const data = semantic ? serializeRoles(currentRoles(), format) : serialize(palette, format)
  const variant = semantic ? (dark() ? '-dark' : '-light') : ''
  const blob = new Blob([data], { type: format === 'css' ? 'text/css' : 'application/json' })
  const link = document.createElement('a')
  link.download = 'alicebyte-' + palette.id + variant + '.' + format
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

// The four anchors correspond to the bow, aster, hair and face in the 770×730 emblem.
const portrait = find('.palette-portrait img')
const source = portrait.src
const anchors = [
  [-3, 32],
  [14, 6],
  [94, 9],
  [105, 54],
]
const origin = palettes[0].colors.slice(0, anchors.length)
const pins = anchors.map(([x, y], index) => {
  const pin = document.createElement('button')
  pin.className = 'pigment'
  pin.style.left = x + '%'
  pin.style.top = y + '%'
  pin.onclick = () => copy(formatValue(palette.colors[index][2], format))
  portrait.parentElement.append(pin)
  return pin
})

// Only tint this preview. Artwork and site branding remain byte-for-byte unchanged.
let artwork
let objectURL
async function tint(selected) {
  if (selected === palettes[0]) {
    portrait.src = source
    if (objectURL) URL.revokeObjectURL(objectURL)
    objectURL = undefined
  } else {
    try {
      artwork ??= fetch(source).then((response) => {
        if (!response.ok) throw new Error('Emblem unavailable')
        return response.text()
      })
      const original = await artwork
      if (selected !== palette) return
      const colors = new Map(origin.map(([, , hex], i) => [hex, selected.colors[i][2]]))
      const svg = original.replace(
        /fill="#([0-9A-F]{6})"/g,
        (_, hex) => 'fill="#' + (colors.get(hex) || hex) + '"'
      )
      const next = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
      portrait.src = next
      if (objectURL) URL.revokeObjectURL(objectURL)
      objectURL = next
    } catch {
      artwork = undefined
      portrait.src = source
    }
  }
}

const tiles = find('.tiles')
const makeTile = () => find('#tile-template').content.firstElementChild.cloneNode(true)
const tileButtons = palettes[0].colors.map((_, i) => {
  const tile = makeTile()
  tile.onclick = () => copy(formatValue(palette.colors[i][2], format))
  if (pins[i]) {
    tile.classList.add('signature-color')
    const highlight = (target, peer) => {
      for (const event of ['pointerenter', 'focus'])
        target.addEventListener(event, () => peer.classList.add('lit'))
      for (const event of ['pointerleave', 'blur'])
        target.addEventListener(event, () => peer.classList.remove('lit'))
    }
    highlight(tile, pins[i])
    highlight(pins[i], tile)
  }
  return tile
})

// Keep the reference data out of the site theme bundle.
const roleGroups = [
  {
    title: ['强调与操作', 'Actions'],
    items: [
      ['accent', '主强调色', 'Accent', '主按钮背景、选中项', 'Buttons and selections'],
      ['onAccent', '按钮文字', 'On accent', '主按钮上的文字与图标', 'Button labels and icons'],
      ['link', '链接', 'Link', '正文中的跳转链接', 'Links in body text'],
    ],
  },
  {
    title: ['背景与文字', 'Surfaces & type'],
    items: [
      ['background', '页面背景', 'Background', '页面底色', 'Main page canvas'],
      ['surface', '表面', 'Surface', '卡片、弹层背景', 'Cards and popovers'],
      ['border', '边框', 'Border', '分隔线、装饰性描边', 'Decorative dividers'],
      ['text', '正文', 'Text', '标题、段落', 'Headings and paragraphs'],
      ['muted', '次要文字', 'Muted', '注释、辅助说明', 'Captions and helper text'],
    ],
  },
  {
    title: ['状态反馈', 'Feedback'],
    items: [
      ['success', '成功', 'Success', '已保存、操作完成', 'Saved or completed'],
      ['warning', '警告', 'Warning', '即将过期、需要确认', 'Expiry and review alerts'],
      ['danger', '错误', 'Danger', '输入错误、删除警示', 'Errors and deletion'],
      ['info', '提示', 'Info', '版本更新、操作提示', 'Updates and tips'],
    ],
  },
]
const roleSections = roleGroups.map(({ items }, index) => {
  const group = document.createElement('section')
  group.append(document.createElement('h2'))
  for (const [key] of items) {
    const tile = makeTile()
    tile.dataset.role = key
    tile.onclick = () => copy(formatValue(currentRoles()[key], format))
    group.append(tile)
  }
  if (index === 0) group.append(find('.action-demo'))
  return group
})

function updateTile(tile, hex, name, description) {
  const value = formatValue(hex, format)
  const label = (english() ? 'Copy ' : '复制') + name + ' ' + value
  tile.ariaLabel = label + ' · ' + description
  tile.style.setProperty('--paint', '#' + hex)
  tile.style.setProperty('--on-paint', contrast(hex, 'FFFFFF') >= 4.5 ? '#fff' : '#10131b')
  tile.querySelector('b').textContent = name
  tile.querySelector('small').textContent = description
  tile.querySelector('code').textContent = value
  return label
}

function renderTiles() {
  tiles.dataset.format = format
  if (tiles.dataset.view !== view) {
    tiles.dataset.view = view
    tiles.replaceChildren(...(view === 'roles' ? roleSections : tileButtons))
  }
  palette.colors.forEach(([name, zh, hex], i) => {
    const label = updateTile(tileButtons[i], hex, english() ? name : zh, english() ? zh : name)
    if (pins[i]) {
      pins[i].ariaLabel = pins[i].title = label
      pins[i].style.backgroundColor = '#' + hex
    }
  })
  if (view !== 'roles') return

  const roles = currentRoles()
  for (const [index, { title, items }] of roleGroups.entries()) {
    const group = roleSections[index]
    group.querySelector('h2').textContent = title[english() ? 1 : 0]
    for (const [key, zh, en, useZh, useEn] of items) {
      const tile = group.querySelector('[data-role="' + key + '"]')
      updateTile(tile, roles[key], english() ? en : zh, english() ? useEn : useZh)
    }
  }
  const example = find('.action-demo')
  example.querySelector('button').textContent = english() ? 'Preview pair' : '预览这组搭配'
  example.style.setProperty('--fill', '#' + roles.accent)
  example.style.setProperty('--label', '#' + roles.onAccent)
  example.querySelector('small').textContent =
    (english() ? 'Contrast ' : '对比度 ') + contrast(roles.accent, roles.onAccent).toFixed(2) + ' : 1'
}

roleSections[0].querySelector('.action-demo button').onclick = () => {
  refreshPreview(true)
  find('.pairing').scrollIntoView({ block: 'center' })
  fg.focus({ preventScroll: true })
}

function refreshPreview(reset) {
  const semantic = view === 'roles'
  const roles = currentRoles()
  const items = semantic
    ? roleGroups.flatMap((group) => group.items.map(([key, zh, en]) => [en, zh, roles[key]]))
    : palette.colors
  for (const select of [fg, bg]) {
    const oldIndex = select.selectedIndex
    select.replaceChildren(...items.map(([name, zh, hex]) => new Option(english() ? name : zh, hex)))
    if (!reset && oldIndex >= 0) select.selectedIndex = oldIndex
    else if (semantic) select.value = select === fg ? roles.onAccent : roles.accent
    else select.selectedIndex = select === fg ? 0 : 3
  }
  preview()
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
  const next = palettes.find((item) => item.id === getPalette()) || palettes[0]
  const previous = palette
  palette = next
  if (palette !== previous) tint(palette)
  const mode = dark() ? ['深色', 'Dark'] : ['浅色', 'Light']
  find('.applied').textContent = english() ? mode[1] + ' · Applied sitewide' : mode[0] + ' · 已应用至全站'
  find('.subtitle').textContent = palette.caption[english() ? 'en' : 'zh']
  tabButtons.forEach((button, i) => {
    button.setAttribute('aria-pressed', String(palette === palettes[i]))
    button.textContent = english() ? palettes[i].title : palettes[i].zh + ' ' + palettes[i].title
  })
  renderTiles()
  refreshPreview(previous !== palette)
}

// An explicit palette link overrides the saved choice. Keep unrelated anchors intact.
function syncFromURL() {
  const linked = palettes.find((item) => item.id === location.hash.slice(1))
  if (linked && linked.id !== getPalette()) setPalette(linked.id)
  if (!palette || palette.id !== getPalette()) showPalette()
}
function syncFromTheme() {
  if (palettes.some((item) => '#' + item.id === location.hash) && location.hash !== '#' + getPalette()) {
    history.replaceState(null, '', '#' + getPalette())
  }
  showPalette()
}

for (const item of palettes) {
  const button = document.createElement('button')
  button.style.setProperty('--chip', '#' + item.colors[5][2])
  button.onclick = () => {
    if (location.hash !== '#' + item.id) location.hash = item.id
    else syncFromURL()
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
for (const button of document.querySelectorAll('.views button')) {
  button.onclick = () => {
    if (view === button.dataset.view) return
    find('.views [aria-pressed="true"]').setAttribute('aria-pressed', 'false')
    button.setAttribute('aria-pressed', 'true')
    view = button.dataset.view
    renderTiles()
    refreshPreview(true)
  }
}
new MutationObserver(showPalette).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-theme'],
})
addEventListener('hashchange', syncFromURL)
document.addEventListener('palettechange', syncFromTheme)
document.addEventListener('langchange', showPalette)
syncFromURL()
