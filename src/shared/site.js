const root = document.documentElement
export const english = () => root.lang === 'en'

function savePreferences() {
  try {
    localStorage.setItem('alicebyte', JSON.stringify({ lang: root.lang, theme: root.dataset.theme }))
  } catch {
    /* Private browsing can disable storage. */
  }
}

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

const links = document.querySelectorAll('#nav a')
const sections = [...document.querySelectorAll('main section[id]')]
let currentLink
function updateNavigation() {
  header.classList.toggle('pinned', scrollY > 16)
  const visible = sections.filter((section) => section.getBoundingClientRect().top < innerHeight * 0.5)
  const active = visible.length ? '/#' + visible.at(-1).id : location.pathname.replace(/\/$/, '') || '/'
  if (active === currentLink) return
  currentLink = active
  links.forEach((link) => {
    if (link.getAttribute('href') === active) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  })
}
updateNavigation()
addEventListener('scroll', updateNavigation, { passive: true })
