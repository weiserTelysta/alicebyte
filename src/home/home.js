import { reveal, arrowSelection } from '../shared/effects.js'
import { palettes } from '../palette/colors.js'
import { english } from '../shared/site.js'
import { getPalette, setPalette } from '../shared/theme.js'

const art = document.querySelector('.art')
const control = document.querySelector('.swatches')

const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let sculpture
let index
let loading

function renderSelection() {
  const previous = index
  index = palettes.findIndex((p) => p.id === getPalette())
  const palette = palettes[index]
  document.querySelector('#current-color').textContent = palette.title
  control.querySelectorAll('button').forEach((button, i) => {
    button.setAttribute('aria-pressed', String(i === index))
    button.title = button.ariaLabel = english() ? palettes[i].title : palettes[i].zh
  })
  if (index === previous) return
  art.querySelector('img').src = '/art/' + palette.id + '.webp'
  document.querySelector('.actions .secondary').href = '/color#' + palette.id
  sculpture?.change(index)
}

palettes.forEach(({ gradient, id }) => {
  const button = document.createElement('button')
  button.style.setProperty('--a', gradient[0])
  button.style.setProperty('--b', gradient[1])
  button.onclick = (e) => {
    if (getPalette() === id) return
    reveal(e, () => {
      if (palettes.some((p) => location.hash === '#' + p.id)) history.replaceState(null, '', '#' + id)
      setPalette(id)
    })
  }
  control.append(button)
})
arrowSelection(control)
// Each strip is a direct link to a palette, including when storage is blocked.
for (const item of palettes) {
  const link = document.createElement('a')
  link.href = '/color#' + item.id
  const label = document.createElement('span')
  label.textContent = item.title
  link.append(label)
  for (const [, , hex] of item.colors.slice(0, 6)) {
    const chip = document.createElement('i')
    chip.style.backgroundColor = '#' + hex
    link.append(chip)
  }
  document.querySelector('.palette-samples').append(link)
}
function fromURL() {
  // Preserve bookmarks from the previous single-page site, even on hash-only navigations.
  if (['#products', '#about'].includes(location.hash))
    return location.replace('/' + location.hash.slice(1))
  setPalette(location.hash.slice(1))
}
fromURL()
renderSelection()
document.addEventListener('palettechange', renderSelection)
addEventListener('hashchange', fromURL)

async function loadMotion() {
  if (!loading && !reduced.matches && !navigator.connection?.saveData) {
    loading = true
    try {
      const { animate } = await import('../sculpture/motion.js')
      sculpture = animate(art, index, reduced)
    } catch {
      // Keep the static render when WebGL or dynamic imports are unavailable.
      art.classList.remove('ready')
    }
  }
}
document.addEventListener('langchange', renderSelection)
reduced.addEventListener('change', loadMotion)
loadMotion()
