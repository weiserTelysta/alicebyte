import { savePreferences } from './theme.js'
const root = document.documentElement
export const english = () => root.lang === 'en'

function translate() {
  for (const item of document.querySelectorAll('[data-en]')) {
    item.dataset.zh ??= item.textContent
    item.textContent = english() ? item.dataset.en : item.dataset.zh
  }
  for (const item of document.querySelectorAll('[data-label]')) {
    item.dataset.labelZh ??= item.ariaLabel
    item.ariaLabel = english() ? item.dataset.label : item.dataset.labelZh
  }
  const language = document.querySelector('#language')
  language.title = language.ariaLabel = english() ? '切换到简体中文' : 'Switch to English'
  document.dispatchEvent(new Event('langchange'))
}

document.querySelector('#language').onclick = () => {
  root.lang = english() ? 'zh-CN' : 'en'
  translate()
  savePreferences()
}
translate()

document.querySelector('#theme').onclick = () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
  savePreferences()
  tintBrowser()
}

const menu = document.querySelector('#menu')
const header = document.querySelector('.masthead')
function showMenu(open) {
  menu.setAttribute('aria-expanded', String(open))
  header.classList.toggle('open', open)
}
menu.onclick = () => {
  const opening = menu.getAttribute('aria-expanded') !== 'true'
  showMenu(opening)
  if (opening) document.querySelector('#nav a').focus({ preventScroll: true })
}
document.addEventListener('click', (e) => {
  if (!menu.contains(e.target)) showMenu(false)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    showMenu(false)
    menu.focus()
  }
})
document.addEventListener('focusin', (e) => {
  if (!header.contains(e.target)) showMenu(false)
})

function tintBrowser() {
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(root)
    .getPropertyValue('--background')
    .trim()
}
tintBrowser()
document.addEventListener('palettechange', tintBrowser)

// Returning from another page may restore a snapshot with stale preferences.
addEventListener('pageshow', (event) => {
  if (!event.persisted) return
  try {
    const saved = JSON.parse(localStorage.getItem('alicebyte'))
    if (
      saved &&
      (saved.lang !== root.lang ||
        saved.theme !== root.dataset.theme ||
        saved.palette !== root.dataset.palette ||
        saved.paused !== (root.dataset.paused === 'true'))
    ) {
      location.reload()
    }
  } catch {}
})
