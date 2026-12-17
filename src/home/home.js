import { palettes } from '../palette/colors.js'
import { english } from '../shared/site.js'
import { getPalette, setPalette, savePreferences } from '../shared/theme.js'

const root = document.documentElement
const art = document.querySelector('.art')
const control = document.querySelector('.swatches')
const pause = document.querySelector('#play')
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
  button.onclick = () => {
    if (palettes.some((p) => location.hash === '#' + p.id)) history.replaceState(null, '', '#' + id)
    setPalette(id)
  }
  control.append(button)
})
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

function updateMotion() {
  const paused = root.dataset.paused === 'true'
  pause.hidden = !sculpture || reduced.matches
  const label = english() ? (paused ? 'Play motion' : 'Pause motion') : paused ? '播放动效' : '暂停动效'
  pause.ariaLabel = label
  pause.querySelector('span').textContent = label
  sculpture?.setPaused(paused)
}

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
  updateMotion()
}
pause.onclick = () => {
  root.dataset.paused = String(root.dataset.paused !== 'true')
  savePreferences()
  updateMotion()
}
art.querySelector('canvas').addEventListener('webglcontextlost', () => {
  sculpture = undefined
  updateMotion()
})
document.addEventListener('langchange', () => {
  renderSelection()
  updateMotion()
})
reduced.addEventListener('change', loadMotion)
loadMotion()
