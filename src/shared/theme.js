import { palettes } from '../palette/colors.js'

const root = document.documentElement
export const getPalette = () => root.dataset.palette

export function savePreferences() {
  const {
    lang,
    dataset: { palette },
  } = root
  try {
    localStorage.setItem('alicebyte', JSON.stringify({ lang, palette }))
  } catch {
    // The page still works when persistent storage is disabled.
  }
}

export function setPalette(id) {
  const palette = palettes.find((item) => item.id === id)
  if (!palette) return
  if (getPalette() === id) {
    if (location.hash === '#' + id) savePreferences()
    return
  }
  root.dataset.theme = palette.mode
  root.dataset.palette = id
  if (palettes.some((p) => location.hash === '#' + p.id) && location.hash !== '#' + id)
    history.replaceState(null, '', '#' + id)
  savePreferences()
  document.dispatchEvent(new Event('palettechange'))
}

export function modeLabel(item, en) {
  return item.mode === 'dark' ? (en ? 'Dark' : '深色') : en ? 'Light' : '浅色'
}
