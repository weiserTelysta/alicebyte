import { reveal, followLight } from './effects.js'
import { palettes } from '../palette/colors.js'
import { savePreferences, getPalette, setPalette, modeLabel } from './theme.js'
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

const trigger = document.querySelector('#theme')
const chooser = document.querySelector('#themes')
function showThemes(open, focus = false) {
  trigger.setAttribute('aria-expanded', String(open))
  chooser.hidden = !open
  if (open) {
    showMenu(false)
    if (focus) chooser.querySelector('[aria-pressed=true]').focus()
  }
}
trigger.onclick = (e) => showThemes(chooser.hidden, !e.detail)
const choices = palettes.map((item) => {
  const button = document.createElement('button')
  const dot = document.createElement('span')
  dot.style.background = 'linear-gradient(140deg,' + item.gradient.join(',') + ')'
  button.append(dot, document.createElement('b'), document.createElement('small'))
  button.onclick = (e) => {
    if (getPalette() !== item.id) reveal(e, () => setPalette(item.id))
    showThemes(false)
    trigger.focus({ preventScroll: true })
  }
  chooser.append(button)
  return button
})
function syncChooser() {
  choices.forEach((button, i) => {
    const item = palettes[i]
    button.setAttribute('aria-pressed', String(getPalette() === item.id))
    button.querySelector('b').textContent = english() ? item.title : item.zh + ' ' + item.title
    button.querySelector('small').textContent = modeLabel(item, english())
  })
}
syncChooser()
document.addEventListener('langchange', syncChooser)
document.addEventListener('palettechange', syncChooser)
chooser.addEventListener('keydown', (e) => {
  if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return
  e.preventDefault()
  choices[
    (choices.indexOf(e.target) + (e.key === 'ArrowUp' ? -1 : 1) + choices.length) % choices.length
  ].focus()
})
for (const name of ['click', 'focusin'])
  document.addEventListener(name, (e) => {
    if (!e.target.closest('.theme-control')) showThemes(false)
  })
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !chooser.hidden) {
    showThemes(false)
    trigger.focus()
  }
})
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
    if (saved && (saved.lang !== root.lang || saved.palette !== root.dataset.palette)) {
      location.reload()
    }
  } catch {}
})

for (const element of document.querySelectorAll('.button, .catalog')) followLight(element)

const back = document.querySelector('.top')
if (back) {
  const visibility = () => {
    const visible = scrollY > innerHeight
    back.classList.toggle('visible', visible)
    back.inert = !visible
  }
  addEventListener('scroll', visibility, { passive: true })
  addEventListener('resize', visibility)
  visibility()
}
