'use client'

import { useSyncExternalStore } from 'react'
import { palettes } from '../palette/colors'
import { paletteModes } from './themeStyles'

const STORAGE_KEY = 'alicebyte'
const paletteIds = new Set(palettes.map((palette) => palette.id))
const paletteListeners = new Set()
const hashListeners = new Set()
let palette = 'aster'
let hash = ''

function storedPalette() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {}
    return paletteIds.has(saved.palette) ? saved.palette : null
  } catch {
    return null
  }
}

function linkedPalette() {
  try {
    const id = location.hash.slice(1)
    return paletteIds.has(id) ? id : null
  } catch {
    return null
  }
}

function currentPalette() {
  return linkedPalette() || storedPalette() || 'aster'
}

function emit(listeners) {
  for (const listener of listeners) listener()
}

function tintBrowser() {
  const meta = document.querySelector('meta[name="theme-color"]')
  if (!meta) return
  meta.content = getComputedStyle(document.documentElement).getPropertyValue('--background').trim()
}

function applyRoot(id) {
  const root = document.documentElement
  root.dataset.palette = id
  root.dataset.theme = paletteModes[id]
  tintBrowser()
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ palette }))
  } catch {
    // Preferences are optional; the current page keeps working without storage.
  }
}

function notifyHash() {
  hash = location.hash
  emit(hashListeners)
}

function syncHash() {
  const next = location.hash
  if (next === hash) return
  notifyHash()
}

export function setPalette(id) {
  if (!paletteIds.has(id)) return
  if (palette === id) {
    if (location.hash === '#' + id) persist()
    return
  }
  palette = id
  applyRoot(id)
  if (linkedPalette() && location.hash !== '#' + id) {
    history.replaceState(history.state, '', '#' + id)
    notifyHash()
  }
  persist()
  emit(paletteListeners)
}

export function pushPaletteHash(id) {
  if (!paletteIds.has(id)) return
  history.pushState(history.state, '', '#' + id)
  notifyHash()
}

export function initializeBrowserState() {
  const root = document.documentElement
  const initial = paletteIds.has(root.dataset.palette) ? root.dataset.palette : currentPalette()
  if (initial !== palette) palette = initial
  applyRoot(palette)
  hash = location.hash
  emit(paletteListeners)
  emit(hashListeners)
}

function syncLocation() {
  syncHash()
  const linked = linkedPalette()
  if (linked) setPalette(linked)
}

export function watchBrowserHistory() {
  const update = syncLocation
  addEventListener('hashchange', update)
  addEventListener('popstate', update)
  return () => {
    removeEventListener('hashchange', update)
    removeEventListener('popstate', update)
  }
}

export function syncFromLocation() {
  syncLocation()
}

function subscribePalette(listener) {
  paletteListeners.add(listener)
  return () => paletteListeners.delete(listener)
}

function subscribeHash(listener) {
  hashListeners.add(listener)
  return () => hashListeners.delete(listener)
}

export function usePalette() {
  return useSyncExternalStore(
    subscribePalette,
    () => palette,
    () => 'aster'
  )
}

export function useCurrentHash() {
  return useSyncExternalStore(
    subscribeHash,
    () => hash || location.hash,
    () => ''
  )
}
