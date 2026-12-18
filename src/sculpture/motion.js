import { createRenderer } from './renderer.js'
import { palettes } from '../palette/colors.js'

export function animate(art, initial, reduced) {
  const canvas = art.querySelector('canvas')
  const renderer = createRenderer(canvas)
  if (!renderer) return

  const weights = palettes.map((_, i) => Number(i === initial))
  const angles = new Float32Array(3)
  let target = initial
  let velocity = 0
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
    if (!anchor) {
      turn += velocity * delta
      velocity *= Math.exp(-delta * 4.8)
    }
    rotation += (turn - rotation) * (anchor ? 1 - Math.exp(-delta * 22) : ease)
    angles[0] = -0.1 + 0.066 * Math.sin(time * 0.56) + tiltY * 0.22
    angles[1] = 0.09 + 0.07 * Math.sin(time * 0.37) + tiltX * 0.23
    angles[2] = 0.04 + rotation - time * 0.064 + scrollY * 0.0009
    renderer.draw(angles, weights, time, tiltX, tiltY)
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
  function pointer(event) {
    const box = canvas.getBoundingClientRect()
    x = Math.min(1, Math.max(-1, ((event.clientX - box.left) * 2) / box.width - 1))
    y = Math.min(1, Math.max(-1, ((event.clientY - box.top) * 2) / box.height - 1))
    return Math.atan2(y, x)
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return
    anchor = { id: e.pointerId, angle: pointer(e), time: e.timeStamp, distance: 0 }
    velocity = 0
    canvas.setPointerCapture(e.pointerId)
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!e.isPrimary) return
    const angle = pointer(e)
    if (!anchor || anchor.id !== e.pointerId) return
    const delta = angle - anchor.angle
    // Unwrap ±π and damp rotation near the center of the flower.
    const step = Math.atan2(Math.sin(delta), Math.cos(delta)) * Math.min(1, Math.hypot(x, y) * 3)
    turn += step
    const speed = (step * 1000) / Math.max(8, e.timeStamp - anchor.time)
    velocity = velocity * 0.6 + Math.max(-4, Math.min(4, speed)) * 0.4
    anchor.distance += Math.abs(step)
    anchor.time = e.timeStamp
    anchor.angle = angle
  })
  function release(e) {
    if (anchor?.id !== e.pointerId) return
    if (e.type !== 'pointerup' || e.timeStamp - anchor.time > 100) velocity = 0
    if (e.type === 'pointerup' && anchor.distance < 0.04) turn -= (2 * Math.PI) / 15
    anchor = null
    x = y = 0
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(type, release)
  canvas.addEventListener('pointerleave', () => {
    if (!anchor) x = y = 0
  })
  return {
    change(next) {
      if (target !== next) turn += 0.7
      target = next
    },
  }
}
