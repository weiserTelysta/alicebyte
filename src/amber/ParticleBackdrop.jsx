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

    function seedNodes() {
      const area = Math.max(1, width * height)
      const count = Math.max(28, Math.min(72, Math.round(area / 22000)))
      nodes = Array.from({ length: count }, (_, idx) => {
        const angle = (idx * 2.39996) % (Math.PI * 2)
        const speed = 0.22 + ((idx * 37) % 100) / 260
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          r: 1.6 + (idx % 3) * 0.75,
          warm: idx % 4 === 0,
        }
      })
    }

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = window.innerWidth
      height = window.innerHeight
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (!nodes.length) seedNodes()
      else {
        for (const n of nodes) {
          if (n.x > width) n.x = Math.random() * width
          if (n.y > height) n.y = Math.random() * height
        }
      }
      if (reduced) drawFrame(false)
    }

    function drawFrame(advance = true) {
      ctx.clearRect(0, 0, width, height)
      const maxDist = Math.min(168, Math.max(115, width * 0.12))
      const maxDistSq = maxDist * maxDist
      const ptrDist = 185
      const ptrDistSq = ptrDist * ptrDist

      if (advance) {
        for (const n of nodes) {
          n.x += n.vx
          n.y += n.vy
          if (n.x < -20) n.x = width + 20
          else if (n.x > width + 20) n.x = -20
          if (n.y < -20) n.y = height + 20
          else if (n.y > height + 20) n.y = -20

          if (pointer.active) {
            const dx = pointer.x - n.x
            const dy = pointer.y - n.y
            const d2 = dx * dx + dy * dy
            if (d2 > 900 && d2 < ptrDistSq) {
              const force = (1 - Math.sqrt(d2) / ptrDist) * 0.014
              n.x += dx * force
              n.y += dy * force
            }
          }
        }
      }

      // Draw dynamic connecting & disconnecting edges between nearby particles
      ctx.lineWidth = 1
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i]
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j]
          const dx = a.x - b.x
          const dy = a.y - b.y
          const d2 = dx * dx + dy * dy
          if (d2 >= maxDistSq) continue
          const t = 1 - Math.sqrt(d2) / maxDist
          ctx.globalAlpha = t * (colors.dark ? 0.28 : 0.2)
          ctx.strokeStyle = a.warm || b.warm ? colors.accent : colors.link
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
          ctx.stroke()
        }
        if (pointer.active) {
          const dx = a.x - pointer.x
          const dy = a.y - pointer.y
          const d2 = dx * dx + dy * dy
          if (d2 < ptrDistSq) {
            const t = 1 - Math.sqrt(d2) / ptrDist
            ctx.globalAlpha = t * (colors.dark ? 0.36 : 0.26)
            ctx.strokeStyle = colors.accent
            ctx.beginPath()
            ctx.moveTo(a.x, a.y)
            ctx.lineTo(pointer.x, pointer.y)
            ctx.stroke()
          }
        }
      }

      // Draw particle nodes
      for (const n of nodes) {
        ctx.globalAlpha = n.warm ? (colors.dark ? 0.72 : 0.56) : colors.dark ? 0.45 : 0.34
        ctx.fillStyle = n.warm ? colors.accent : colors.ink
        ctx.beginPath()
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }

    function loop() {
      if (!alive) return
      if (!document.hidden) drawFrame(true)
      rafId = requestAnimationFrame(loop)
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
