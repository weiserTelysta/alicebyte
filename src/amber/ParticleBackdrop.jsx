'use client'

import { useEffect, useRef } from 'react'

function readPaletteColors() {
  const style = getComputedStyle(document.documentElement)
  const dark = document.documentElement.dataset.theme === 'dark'
  return {
    dark,
    accent: style.getPropertyValue('--accent').trim() || '#566fe0',
    link: style.getPropertyValue('--link').trim() || '#809bcb',
    ink: style.getPropertyValue('--text').trim() || '#19385e',
  }
}

export function ParticleBackdrop({ className }) {
  const canvasRef = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let colors = readPaletteColors()
    let width = 0
    let height = 0
    let dpr = 1
    let rafId = 0
    let alive = true
    const pointer = { x: -9999, y: -9999, active: false }
    let nodes = []

    // Stratified jittered grid guarantees airy, balanced density with zero clumping.
    function seedNodes() {
      const mobile = width < 720 || window.matchMedia('(pointer: coarse)').matches
      const target = mobile ? 18 : 38
      const cell = Math.max(
        mobile ? 180 : 150,
        Math.min(230, Math.round(Math.sqrt((width * height) / target)))
      )
      const cols = Math.max(mobile ? 3 : 4, Math.ceil(width / cell))
      const rows = Math.max(3, Math.ceil(height / cell))
      const cw = width / cols
      const ch = height / rows
      const list = []
      let idx = 0
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const angle = (idx * 2.3999632) % (Math.PI * 2)
          const speed = 0.14 + ((idx * 29) % 100) / 520
          const x = (c + 0.18 + Math.random() * 0.64) * cw
          const y = (r + 0.18 + Math.random() * 0.64) * ch
          list.push({
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            r: idx % 5 === 0 ? 2.0 : 1.25 + (idx % 2) * 0.35,
            warm: idx % 5 === 0,
          })
          idx++
        }
      }
      nodes = list
    }

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = window.innerWidth
      height = window.innerHeight
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      seedNodes()
      if (reduced) drawFrame(false, 1)
    }

    let edgeCounts = new Uint8Array(64)

    function drawFrame(advance = true, dtScale = 1) {
      ctx.clearRect(0, 0, width, height)
      const count = nodes.length
      if (edgeCounts.length < count) edgeCounts = new Uint8Array(count)
      else edgeCounts.fill(0, 0, count)
      const maxDist = Math.min(200, Math.max(140, width * 0.135))
      const maxDistSq = maxDist * maxDist
      const minSep = 88
      const minSepSq = minSep * minSep
      const maxSpeed = 0.34

      if (advance) {
        // Gentle pairwise separation prevents local clusters or knots
        for (let i = 0; i < count; i++) {
          const a = nodes[i]
          for (let j = i + 1; j < count; j++) {
            const b = nodes[j]
            const dx = a.x - b.x
            const dy = a.y - b.y
            const d2 = dx * dx + dy * dy
            if (d2 > 1 && d2 < minSepSq) {
              const d = Math.sqrt(d2)
              const push = ((minSep - d) / minSep) * 0.012 * dtScale
              const nx = (dx / d) * push
              const ny = (dy / d) * push
              a.vx += nx
              a.vy += ny
              b.vx -= nx
              b.vy -= ny
            }
          }

          // Subtle pointer ripple (pushes gently outward instead of clumping into a knot)
          if (pointer.active) {
            const dx = a.x - pointer.x
            const dy = a.y - pointer.y
            const d2 = dx * dx + dy * dy
            const ptrR = 130
            if (d2 > 4 && d2 < ptrR * ptrR) {
              const d = Math.sqrt(d2)
              const push = ((ptrR - d) / ptrR) * 0.022 * dtScale
              a.vx += (dx / d) * push
              a.vy += (dy / d) * push
            }
          }

          // Smooth speed damping & steady gentle drift
          const spd = Math.hypot(a.vx, a.vy)
          if (spd > maxSpeed) {
            a.vx = (a.vx / spd) * maxSpeed
            a.vy = (a.vy / spd) * maxSpeed
          } else if (spd < 0.08) {
            a.vx *= 1.03
            a.vy *= 1.03
          }

          a.x += a.vx * dtScale
          a.y += a.vy * dtScale
          if (a.x < -30) a.x = width + 30
          else if (a.x > width + 30) a.x = -30
          if (a.y < -30) a.y = height + 30
          else if (a.y > height + 30) a.y = -30
        }
      }

      // Limit each node to its closest 3 neighbors -> clean, refined geometric filaments
      const maxEdgesPerNode = 3
      const candidates = []

      for (let i = 0; i < count; i++) {
        const a = nodes[i]
        for (let j = i + 1; j < count; j++) {
          const b = nodes[j]
          const dx = a.x - b.x
          const dy = a.y - b.y
          const d2 = dx * dx + dy * dy
          if (d2 < maxDistSq) {
            candidates.push([d2, i, j])
          }
        }
      }
      candidates.sort((u, v) => u[0] - v[0])

      ctx.lineWidth = 0.75
      ctx.lineCap = 'round'
      for (let k = 0; k < candidates.length; k++) {
        const [d2, i, j] = candidates[k]
        if (edgeCounts[i] >= maxEdgesPerNode || edgeCounts[j] >= maxEdgesPerNode) continue
        edgeCounts[i]++
        edgeCounts[j]++

        const a = nodes[i]
        const b = nodes[j]
        const rawT = 1 - Math.sqrt(d2) / maxDist
        // Smoothstep fade in/out when lines connect and disconnect
        const smooth = rawT * rawT * (3 - 2 * rawT)
        ctx.globalAlpha = smooth * (colors.dark ? 0.24 : 0.19)
        ctx.strokeStyle = a.warm || b.warm ? colors.accent : colors.link
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
      }

      // Pointer fine constellation filaments (closest 3 nodes only)
      if (pointer.active) {
        const pMax = 175
        const pMaxSq = pMax * pMax
        const near = []
        for (let i = 0; i < count; i++) {
          const a = nodes[i]
          const dx = a.x - pointer.x
          const dy = a.y - pointer.y
          const d2 = dx * dx + dy * dy
          if (d2 < pMaxSq) near.push([d2, a])
        }
        near.sort((u, v) => u[0] - v[0])
        for (let i = 0; i < Math.min(3, near.length); i++) {
          const [d2, a] = near[i]
          const rawT = 1 - Math.sqrt(d2) / pMax
          const smooth = rawT * rawT * (3 - 2 * rawT)
          ctx.globalAlpha = smooth * (colors.dark ? 0.3 : 0.22)
          ctx.strokeStyle = colors.accent
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(pointer.x, pointer.y)
          ctx.stroke()
        }
      }

      // Crisp sub-pixel nodes with delicate micro-halo on accent stars
      for (let i = 0; i < count; i++) {
        const n = nodes[i]
        if (n.warm) {
          ctx.globalAlpha = colors.dark ? 0.16 : 0.13
          ctx.fillStyle = colors.accent
          ctx.beginPath()
          ctx.arc(n.x, n.y, n.r * 3.1, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.globalAlpha = n.warm ? (colors.dark ? 0.68 : 0.56) : colors.dark ? 0.38 : 0.3
        ctx.fillStyle = n.warm ? colors.accent : colors.ink
        ctx.beginPath()
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }

    let lastTime = 0
    const MIN_FRAME_MS = 24 // ~40fps keeps gentle drift buttery while cutting 120Hz GPU load by 65%

    function loop(now) {
      if (!alive) return
      rafId = requestAnimationFrame(loop)
      if (document.hidden) return
      if (lastTime && now - lastTime < MIN_FRAME_MS) return
      const dtScale = lastTime ? Math.min(2.4, (now - lastTime) / 16.67) : 1
      lastTime = now
      drawFrame(true, dtScale)
    }

    const onPointerMove = (e) => {
      pointer.x = e.clientX
      pointer.y = e.clientY
      pointer.active = true
    }
    const onPointerLeave = () => {
      pointer.active = false
    }

    const observer = new MutationObserver(() => {
      colors = readPaletteColors()
      if (reduced) drawFrame(false)
    })
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-palette', 'data-theme'],
    })

    resize()
    window.addEventListener('resize', resize)
    if (!reduced) {
      window.addEventListener('pointermove', onPointerMove, { passive: true })
      window.addEventListener('pointerleave', onPointerLeave, { passive: true })
      rafId = requestAnimationFrame(loop)
    }

    return () => {
      alive = false
      cancelAnimationFrame(rafId)
      observer.disconnect()
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerleave', onPointerLeave)
    }
  }, [])

  return (
    <div className={className} aria-hidden="true">
      <div className="amber-mesh" />
      <canvas ref={canvasRef} className="amber-particles" />
    </div>
  )
}
