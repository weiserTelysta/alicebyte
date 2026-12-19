import { createSpin } from './spin.js'
import { createRenderer } from './renderer.js'
import { palettes } from '../palette/colors.js'

export function animate(art, initial, reduced) {
  const canvas = art.querySelector('canvas')
  let renderer = createRenderer(canvas)
  if (!renderer) return

  const weights = palettes.map((_, i) => Number(i === initial))
  const angles = new Float32Array(3)
  let target = initial
  const spin = createSpin()
  let frame,
    previous = 0,
    time = 0,
    active = false,
    lost = false,
    destroyed = false
  let x = 0,
    y = 0,
    tiltX = 0,
    tiltY = 0,
    pressure = 0,
    hover = 0
  let pulseOrigin = 0,
    pulseAge = 1
  let pointerId = null
  let inside = false
  let resolution = Math.min(2, Math.max(1.5, devicePixelRatio))
  let slowFrames = 0
  const lifecycle = new AbortController()
  const { signal } = lifecycle

  function resize() {
    if (!renderer) return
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
    const response = 1 - Math.exp(-delta * 15)
    tiltX += (x - tiltX) * response
    tiltY += (y - tiltY) * response
    pressure += (Number(spin.held) - pressure) * (1 - Math.exp(-delta * 24))
    hover += (Number(inside) - hover) * response
    angles[0] = -0.1 + 0.05 * Math.sin(time * 0.56) + tiltY * 0.105
    angles[1] = 0.09 + 0.05 * Math.sin(time * 0.37) + tiltX * 0.11
    angles[2] = 0.04 + spin.tick(delta)
    pulseAge = Math.min(1, pulseAge + delta)
    renderer?.draw(angles, weights, time, tiltX, tiltY, pressure, hover, pulseOrigin, pulseAge)
    if (!art.classList.contains('ready')) art.classList.add('ready')
    frame = requestAnimationFrame(draw)
  }

  function sync() {
    cancelAnimationFrame(frame)
    frame = undefined
    if (!lost && active && !reduced.matches && !document.hidden) {
      previous = performance.now()
      frame = requestAnimationFrame(draw)
    } else {
      spin.release(0, true)
      pointerId = null
      x = y = 0
      inside = false
      if (lost || reduced.matches) art.classList.remove('ready')
    }
  }
  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(art)
  const intersectionObserver = new IntersectionObserver(([entry]) => {
    active = entry.isIntersecting
    sync()
  })
  intersectionObserver.observe(art)
  reduced.addEventListener('change', sync, { signal })
  document.addEventListener('visibilitychange', sync, { signal })
  canvas.addEventListener(
    'webglcontextlost',
    (event) => {
      event.preventDefault()
      lost = true
      sync()
    },
    { signal }
  )
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      const restored = createRenderer(canvas)
      if (!restored) return
      renderer = restored
      lost = false
      resize()
      sync()
    },
    { signal }
  )
  function pointer(event) {
    const box = canvas.getBoundingClientRect()
    const point = {
      x: (2 * (event.clientX - box.left)) / box.width - 1,
      y: (2 * (event.clientY - box.top)) / box.height - 1,
      time: event.timeStamp,
    }
    x = Math.max(-1, Math.min(1, point.x))
    y = Math.max(-1, Math.min(1, point.y))
    inside = Math.hypot(point.x, point.y) < 1
    return point
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.isPrimary || e.button !== 0 || spin.held) return
      pointerId = e.pointerId
      const point = pointer(e)
      spin.grab(point)
      pulseOrigin = Math.atan2(-point.y, point.x) - angles[2]
      pulseAge = 0
      canvas.setPointerCapture(pointerId)
    },
    { signal }
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!e.isPrimary || (spin.held && e.pointerId !== pointerId)) return
      spin.move(pointer(e))
    },
    { signal }
  )
  function release(e) {
    if (e.pointerId !== pointerId) return
    spin.release(e.timeStamp, e.type !== 'pointerup')
    pointerId = null
    if (e.pointerType !== 'mouse' || !inside) {
      inside = false
      x = y = 0
    }
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(type, release, { signal })
  canvas.addEventListener(
    'pointerleave',
    () => {
      if (!spin.held) {
        x = y = 0
        inside = false
      }
    },
    { signal }
  )
  canvas.addEventListener(
    'keydown',
    (e) => {
      if (e.repeat || !['Enter', ' ', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
      e.preventDefault()
      pulseOrigin = Math.PI / 2 - angles[2]
      pulseAge = 0
      spin.nudge(e.key === 'ArrowLeft' ? 1 : -1)
    },
    { signal }
  )
  return {
    change(next) {
      if (destroyed) return
      if (next !== target && active && !reduced.matches) spin.changeMaterial()
      if (!active || reduced.matches || lost || document.hidden) {
        weights.fill(0)
        weights[next] = 1
      }
      target = next
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      lifecycle.abort()
      resizeObserver.disconnect()
      intersectionObserver.disconnect()
      cancelAnimationFrame(frame)
      frame = undefined
      active = false
      art.classList.remove('ready')
      renderer?.dispose()
      renderer = null
    },
  }
}
