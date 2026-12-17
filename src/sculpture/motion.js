import { createRenderer } from './renderer.js'
import { palettes } from '../palette/colors.js'

export function animate(art, initial, reduced) {
  const canvas = art.querySelector('canvas')
  const renderer = createRenderer(canvas)
  if (!renderer) return

  const weights = palettes.map((_, i) => Number(i === initial))
  const angles = new Float32Array(3)
  let target = initial
  let frame,
    previous = 0,
    time = 0,
    active = false,
    lost = false
  let x = 0,
    y = 0,
    tiltX = 0,
    tiltY = 0,
    rotation = 0,
    turn = 0
  let anchor = null
  let resolution = Math.min(2, Math.max(1.5, devicePixelRatio))
  let slowFrames = 0

  function resize() {
    renderer.resize(Math.min(1440, art.clientWidth * resolution))
  }

  function draw(now) {
    const delta = Math.min(0.05, (now - previous) / 1000)
    previous = now
    // Reduce fragment work if the GPU consistently misses its frame budget.
    if (delta > 0.029) slowFrames++
    else slowFrames = Math.max(0, slowFrames - 1)
    if (slowFrames > 15 && resolution > 1) {
      resolution = Math.max(1, resolution - 0.5)
      slowFrames = 0
      resize()
    }
    time += delta
    const ease = 1 - Math.exp(-delta * 7)
    for (let i = 0; i < weights.length; i++) {
      weights[i] += (Number(i === target) - weights[i]) * ease
    }
    tiltX += (x - tiltX) * ease
    tiltY += (y - tiltY) * ease
    rotation += (turn - rotation) * ease
    angles[0] = -0.1 + 0.066 * Math.sin(time * 0.56) + tiltY * 0.22
    angles[1] = 0.09 + 0.07 * Math.sin(time * 0.37) + tiltX * 0.23
    angles[2] = 0.04 + rotation - time * 0.064 + scrollY * 0.0009
    renderer.draw(angles, weights, time)
    art.classList.add('ready')
    frame = requestAnimationFrame(draw)
  }

  function sync() {
    cancelAnimationFrame(frame)
    if (!lost && active && !reduced.matches && !document.hidden) {
      previous = performance.now()
      frame = requestAnimationFrame(draw)
    } else {
      art.classList.remove('ready')
    }
  }
  new ResizeObserver(resize).observe(art)
  new IntersectionObserver(([entry]) => {
    active = entry.isIntersecting
    sync()
  }).observe(art)
  reduced.addEventListener('change', sync)
  document.addEventListener('visibilitychange', sync)
  canvas.addEventListener('webglcontextlost', () => {
    lost = true
    sync()
  })
  canvas.addEventListener('pointerdown', (e) => {
    anchor = { left: e.clientX, angle: turn }
    canvas.setPointerCapture(e.pointerId)
  })
  canvas.addEventListener('lostpointercapture', () => {
    anchor = null
    x = y = 0
  })
  canvas.addEventListener('pointermove', (e) => {
    const bounds = canvas.getBoundingClientRect()
    x = ((e.clientX - bounds.left) * 2) / bounds.width - 1
    y = ((e.clientY - bounds.top) * 2) / bounds.height - 1
    if (anchor) turn = anchor.angle + ((e.clientX - anchor.left) * 5) / bounds.width
  })
  canvas.addEventListener('pointerleave', () => {
    x = y = 0
  })
  return {
    change(next) {
      if (target !== next) turn += 0.7
      target = next
    },
  }
}
