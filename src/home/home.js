import { palettes } from '../palette/colors.js'
import { english } from '../shared/site.js'

const hero = document.querySelector('.hero')
const art = hero.querySelector('.art')
const control = hero.querySelector('.swatches')
const preview = document.querySelector('.spectrum')
let index = 0
let sculpture

function select(next) {
  index = next
  const palette = palettes[index]
  hero.dataset.palette = palette.id
  document.querySelector('#current-color').textContent = palette.title
  control.querySelectorAll('button').forEach((button, i) => {
    button.setAttribute('aria-pressed', String(i === index))
    button.title = button.ariaLabel = english() ? palettes[i].title : palettes[i].zh
  })
  art.querySelector('img').src = '/art/' + palette.id + '.webp'
  document.querySelectorAll('.hero a[href^="/color"], .color-link').forEach((link) => {
    link.href = index === 0 ? '/color' : '/color#' + palette.id
  })
  sculpture?.change(index)
}

palettes.forEach(({ gradient, colors }, i) => {
  const button = document.createElement('button')
  button.style.setProperty('--a', gradient[0])
  button.style.setProperty('--b', gradient[1])
  button.onclick = () => select(i)
  control.append(button)
  for (const j of [5, 6, 7, 2]) {
    const strip = document.createElement('i')
    strip.style.background = '#' + colors[j][2]
    preview.append(strip)
  }
})
select(0)
document.addEventListener('langchange', () => select(index))

// Keep the still image for reduced motion, data saver, and unsupported devices.
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
if (!reduced.matches && !navigator.connection?.saveData) {
  import('../sculpture/motion.js')
    .then(({ animate }) => {
      sculpture = animate(art, index, reduced)
    })
    .catch(() => art.classList.remove('ready'))
}

// Progressive enhancement: there is no CSS that hides unread sections.
if (!reduced.matches && 'IntersectionObserver' in window) {
  const reveal = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue
        target.classList.add('reveal')
        reveal.unobserve(target)
      }
    },
    { threshold: 0.12 }
  )
  document
    .querySelectorAll('.section-title, .upcoming, .color-link, .signature')
    .forEach((item) => reveal.observe(item))
}
