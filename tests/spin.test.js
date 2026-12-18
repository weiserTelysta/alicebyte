import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSpin, rotationStep, petalAngle } from '../src/sculpture/spin.js'

const start = { x: 0.75, y: 0, time: 0 }
const down = { x: 0.65, y: 0.375, time: 110 }
test('Drag follows screen direction and cannot flip across the hub', () => {
  assert.ok(rotationStep(start, down) < 0)
  assert.ok(rotationStep(down, start) > 0)
  assert.equal(rotationStep(start, { x: -0.7, y: 0.05 }), 0)
  const spin = createSpin()
  spin.grab(start)
  spin.move(down)
  assert.equal(spin.tick(0.016), rotationStep(start, down))
  assert.equal(spin.tick(0.03), rotationStep(start, down))
})
test('A flick travels consistently across frame rates', () => {
  function flick(fps) {
    const spin = createSpin()
    spin.grab(start)
    spin.move(down)
    spin.release(111)
    for (let i = 0; i < fps; i++) spin.tick(1 / fps)
    return spin.tick(0)
  }
  assert.ok(flick(60) < rotationStep(start, down))
  assert.ok(Math.abs(flick(30) - flick(120)) < 0.001)
})
test('A tap advances one petal. Scroll cancellation does not trigger a tap', () => {
  const spin = createSpin()
  spin.grab(start)
  spin.release(90, true)
  assert.ok(Math.abs(spin.tick(0.02)) < 0.0001)
  spin.grab(start)
  spin.release(100)
  for (let i = 0; i < 30; i++) spin.tick(1 / 60)
  assert.ok(Math.abs(spin.tick(0) + petalAngle) < 0.01)
})

test('Changing material turns two petals and can be interrupted', () => {
  const spin = createSpin()
  spin.changeMaterial()
  for (let i = 0; i < 34; i++) spin.tick(1 / 60)
  assert.ok(Math.abs(spin.tick(0) + 2 * petalAngle) < 0.001)
  spin.changeMaterial()
  const angle = spin.tick(0.25)
  spin.grab(start)
  assert.equal(spin.tick(0.5), angle)
})
