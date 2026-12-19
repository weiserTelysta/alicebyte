import { flushSync } from 'react-dom'

const reduced =
  typeof window === 'undefined' ? { matches: false } : matchMedia('(prefers-reduced-motion: reduce)')
let running

// The markup and saved preferences are updated together, even without transitions.
export function reveal(event, update) {
  if (!document.startViewTransition || reduced.matches || !event) {
    update()
    return
  }
  running?.skipTransition()
  const box = event.currentTarget.getBoundingClientRect()
  const x = event.detail ? event.clientX : box.left + box.width / 2
  const y = event.detail ? event.clientY : box.top + box.height / 2
  const radius = Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)))
  const root = document.documentElement
  root.style.setProperty('--origin', x + 'px ' + y + 'px')
  root.style.setProperty('--radius', radius + 'px')
  root.classList.add('revealing')
  const transition = document.startViewTransition(() => {
    flushSync(update)
  })
  running = transition
  // A second gesture or navigation can supersede capture before the first frame.
  transition.ready.catch((error) => {
    if (!['AbortError', 'InvalidStateError'].includes(error.name)) console.error(error)
  })
  transition.finished.finally(() => {
    if (running !== transition) return
    running = undefined
    root.classList.remove('revealing')
  })
}

export function followLight(element) {
  let frame
  function place(e) {
    if (reduced.matches) return
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      const rect = element.getBoundingClientRect()
      element.style.setProperty('--light-x', e.clientX - rect.left + 'px')
      element.style.setProperty('--light-y', e.clientY - rect.top + 'px')
    })
  }
  element.addEventListener('pointermove', place, { passive: true })
  element.addEventListener('pointerdown', place, { passive: true })
}

export function arrowSelection(group) {
  group.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return
    const choices = [...group.querySelectorAll('button')]
    const active = choices.indexOf(e.target)
    if (active < 0) return
    e.preventDefault()
    const next = choices[(active + (e.key === 'ArrowLeft' ? -1 : 1) + choices.length) % choices.length]
    next.focus()
    next.click()
  })
}
