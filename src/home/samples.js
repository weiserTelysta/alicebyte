import { palettes } from '../palette/colors.js'
import { formatOKLCH } from '../palette/values.js'
import { english } from '../shared/site.js'
import { getPalette, setPalette } from '../shared/theme.js'
import { copyText } from '../shared/clipboard.js'
import { reveal } from '../shared/effects.js'

export function mountSamples() {
  const panel = document.querySelector('.palette-samples')
  const tip = document.createElement('div')
  tip.className = 'chip-tip'
  tip.setAttribute('role', 'status')
  tip.setAttribute('aria-atomic', 'true')
  panel.append(tip)
  let current,
    timer,
    request = 0

  function dismiss() {
    clearTimeout(timer)
    timer = null
    current = null
    request++
    tip.classList.remove('open')
  }

  function display(button, message) {
    dismiss()
    current = button
    tip.textContent = message
    const x = button.offsetLeft + button.offsetWidth / 2
    const half = tip.offsetWidth / 2
    tip.style.left = Math.min(panel.clientWidth - half, Math.max(half, x)) + 'px'
    // Reserve the margin above or below the whole grid. Never cover a sibling color.
    const bounds = panel.getBoundingClientRect()
    const space = tip.offsetHeight + 12
    const below = bounds.top < space || (innerWidth <= 850 && bounds.bottom + space < innerHeight)
    tip.classList.toggle('below', below)
    tip.classList.add('open')
  }

  const labels = []
  function chip([name, zh, hex]) {
    const button = document.createElement('button')
    button.className = 'chip'
    const value = '#' + hex
    const hint = value + '  ·  ' + formatOKLCH(hex)
    button.style.backgroundColor = value
    function label() {
      button.ariaLabel = (english() ? 'Copy ' + name : '复制' + zh) + ' ' + value
    }
    labels.push(label)
    button.onpointerenter = (e) => {
      if (e.pointerType === 'mouse') display(button, hint)
    }
    button.onfocus = () => {
      if (button.matches(':focus-visible')) display(button, hint)
    }
    button.onblur = () => {
      if (current === button) dismiss()
    }
    button.onpointerleave = () => {
      if (current === button && !button.matches(':focus-visible') && !timer) dismiss()
    }
    button.onclick = async () => {
      const id = ++request
      const copied = await copyText(value, english() ? 'Copy color' : '复制色值')
      if (!copied || id !== request) return
      display(button, (english() ? 'Copied ' : '已复制 ') + value)
      timer = setTimeout(dismiss, 1250)
    }
    return button
  }

  const names = palettes.map((item) => {
    const row = document.createElement('div')
    row.className = 'palette-row'
    row.setAttribute('role', 'group')
    row.ariaLabel = item.title
    const name = document.createElement('button')
    name.className = 'palette-name'
    name.textContent = item.title
    name.onclick = (e) => {
      dismiss()
      if (getPalette() !== item.id) reveal(e, () => setPalette(item.id))
    }
    row.append(name, ...item.colors.slice(0, 6).map(chip))
    panel.append(row)
    return name
  })
  function sync() {
    dismiss()
    for (const label of labels) label()
    names.forEach((button, i) =>
      button.setAttribute('aria-pressed', String(palettes[i].id === getPalette()))
    )
  }
  sync()
  document.addEventListener('palettechange', sync)
  document.addEventListener('langchange', sync)
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') dismiss()
  })
  window.addEventListener('resize', dismiss)
}
