import { palettes } from '../palette/colors.js'

const root = document.documentElement
export const getPalette = () => root.dataset.palette

export function savePreferences() {
  const {
    lang,
    dataset: { theme, palette, paused },
  } = root
  try {
    localStorage.setItem('alicebyte', JSON.stringify({ lang, theme, palette, paused: paused === 'true' }))
  } catch {
    // The page still works when persistent storage is disabled.
  }
}

export function setPalette(id) {
  if (getPalette() === id || !palettes.some((p) => p.id === id)) return
  root.dataset.palette = id
  savePreferences()
  document.dispatchEvent(new Event('palettechange'))
}
