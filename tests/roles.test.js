import assert from 'node:assert/strict'
import { test } from 'node:test'
import { palettes } from '../src/palette/colors.js'
import { getRoles, serializeRoles } from '../src/palette/roles.js'
import { contrast } from '../src/palette/values.js'

const surfaces = ['background', 'surface', 'raised']
const foregrounds = ['text', 'muted', 'link', 'accent', 'success', 'warning', 'danger', 'info']
const roleNames = [...surfaces, ...foregrounds, 'border', 'onAccent']

test('Four fixed palettes, two light followed by two dark', () => {
  assert.deepEqual(
    palettes.map((p) => p.mode),
    ['light', 'light', 'dark', 'dark']
  )
  assert.equal(new Set(palettes.map((p) => getRoles(p.id).accent)).size, 4)
})
for (const { id, title, mode } of palettes) {
  const label = title + ' ' + mode
  const roles = getRoles(id)
  assert.equal(contrast(roles.background, 'FFFFFF') > 4.5, mode === 'dark')
  test(label + ' supports readable foregrounds and button labels', () => {
    // Decorative dividers are not text. Only check intended foreground/background pairs.
    function check(fg, bg) {
      const ratio = contrast(roles[fg], roles[bg])
      assert.ok(ratio >= 4.5, label + ' ' + fg + ' on ' + bg + ' has contrast ' + ratio)
    }
    for (const bg of surfaces) {
      for (const fg of foregrounds) check(fg, bg)
    }
    check('onAccent', 'accent')
  })

  test(label + ' exports every role to JSON and CSS', () => {
    assert.deepEqual(Object.keys(roles).sort(), [...roleNames].sort())
    const json = JSON.parse(serializeRoles(roles, 'json'))
    const css = serializeRoles(roles, 'css')
    assert.deepEqual(Object.keys(json).sort(), [...roleNames].sort())
    assert.match(css, /^:root\s*\{[^{}]+\}\s*$/)
    assert.equal(css.match(/--[\w-]+\s*:/g)?.length, roleNames.length)

    for (const role of roleNames) {
      assert.match(roles[role], /^[A-F0-9]{6}$/)
      assert.equal(json[role], '#' + roles[role])
      const key = role === 'onAccent' ? 'on-accent' : role
      assert.ok(css.includes('--' + key + ': ' + json[role] + ';'), label + ' missing --' + key)
    }
  })
}
test('Unknown and inherited keys fall back to Aster', () => {
  for (const id of ['missing', '__proto__', 'constructor'])
    assert.deepEqual(getRoles(id), getRoles('aster'))
})

test('The theme-button hover wash keeps its accent icon readable', () => {
  for (const { id } of palettes) {
    const { accent, background } = getRoles(id)
    const mix = (a, b) => Math.round(a * 0.1 + b * 0.9)
    const washed = ['0', '2', '4']
      .map((start) =>
        mix(
          parseInt(accent.slice(Number(start), Number(start) + 2), 16),
          parseInt(background.slice(Number(start), Number(start) + 2), 16)
        )
      )
      .map((part) => part.toString(16).padStart(2, '0'))
      .join('')
    assert.ok(contrast(accent, washed) >= 4.5, id + ' theme-button hover contrast')
  }
})
