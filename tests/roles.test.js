import assert from 'node:assert/strict'
import { test } from 'node:test'
import { palettes } from '../src/palette/colors.js'
import { getRoles, serializeRoles } from '../src/palette/roles.js'
import { contrast } from '../src/palette/values.js'

const surfaces = ['background', 'surface', 'raised']
const foregrounds = ['text', 'muted', 'link', 'accent', 'success', 'warning', 'danger', 'info']
const roleNames = [...surfaces, ...foregrounds, 'border', 'onAccent']

for (const { id, title } of palettes) {
  test(title + ' resolves distinct light and dark themes', () => {
    const light = getRoles(id)
    const dark = getRoles(id, true)
    assert.deepEqual(light, getRoles(id, false))
    assert.notEqual(light.background, dark.background)
    assert.notEqual(light.accent, dark.accent)
    if (id !== 'aster') {
      assert.notEqual(light.accent, getRoles('aster').accent)
      assert.notEqual(dark.accent, getRoles('aster', true).accent)
    }
  })

  for (const dark of [false, true]) {
    const label = title + (dark ? ' dark' : ' light')
    const roles = getRoles(id, dark)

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
}

test('Unknown and inherited keys fall back to the matching Aster theme', () => {
  for (const dark of [true, false]) {
    for (const id of ['missing', '__proto__', 'constructor']) {
      assert.deepEqual(getRoles(id, dark), getRoles('aster', dark))
    }
  }
})
