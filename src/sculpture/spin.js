// Points are screen-space coordinates relative to the flower's radius.
// WebGL rotates counterclockwise, whereas screen Y increases downwards.
export function rotationStep(from, to) {
  const dot = from.x * to.x + from.y * to.y
  const cross = from.y * to.x - from.x * to.y
  // Ignore the hollow hub and jumps across it, where angle is unstable.
  if (dot <= 0) return 0
  const radius = Math.min(Math.hypot(from.x, from.y), Math.hypot(to.x, to.y))
  const grip = Math.min(1, Math.max(0, (radius - 0.14) / 0.18))
  return Math.atan2(cross, dot) * grip
}

export const petalAngle = (2 * Math.PI) / 15
const friction = 3.9

export function createSpin() {
  let angle = 0,
    speed = 0,
    step = 0,
    idle = 1
  let grip = null
  let turnTime = 1
  return {
    get held() {
      return grip !== null
    },
    grab(point) {
      turnTime = 1
      grip = { point, start: point, moved: false }
      speed = step = idle = 0
    },
    move(point) {
      if (!grip) return
      const { start } = grip
      if (!grip.moved && Math.hypot(point.x - start.x, point.y - start.y) < 0.022) return
      grip.moved = true
      const delta = rotationStep(grip.point, point)
      const dt = Math.max(0.002, (point.time - grip.point.time) / 1000)
      angle += delta
      const impulse = Math.max(-5, Math.min(5, delta / dt))
      speed += (impulse - speed) * (1 - Math.exp(-dt * 32))
      grip.point = point
    },
    release(now, cancel = false) {
      if (!grip) return
      const tap = !cancel && !grip.moved && now - grip.start.time < 350
      if (cancel || !grip.moved) speed = 0
      else speed *= Math.exp(-Math.max(0, now - grip.point.time - 16) / 30)
      grip = null
      if (tap) this.nudge()
    },
    changeMaterial() {
      if (grip) return
      speed = idle = step = turnTime = 0
    },
    nudge(direction = -1) {
      if (grip) return
      turnTime = 1
      speed = idle = 0
      step += direction * petalAngle
    },
    tick(dt) {
      if (grip) return angle
      if (turnTime < 1) {
        // Smooth start and stop. Grabbing always cancels the remaining turn.
        const next = Math.min(1, turnTime + dt / 0.56)
        angle -= 2 * petalAngle * (smooth(next) - smooth(turnTime))
        turnTime = next
        return angle
      }
      // Integrate drag analytically so a flick travels equally far at 30 and 120 Hz.
      const decay = Math.exp(-friction * dt)
      angle += (speed * (1 - decay)) / friction
      speed *= decay
      const travel = step * (1 - Math.exp(-dt * 11))
      angle += travel
      step -= travel
      idle += (1 - idle) * (1 - Math.exp(-dt * 1.15))
      angle -= 0.064 * idle * idle * dt
      return angle
    },
  }
}

function smooth(t) {
  return t * t * (3 - 2 * t)
}
