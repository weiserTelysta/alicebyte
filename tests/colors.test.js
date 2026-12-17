import assert from 'node:assert/strict'
import { test } from 'node:test'
import { palettes } from '../src/palette/colors.js'
import { contrast, formatValue, serialize } from '../src/palette/values.js'

test('Canonical color conversions', () => {
  assert.equal(formatValue('19385E', 'RGB'), 'rgb(25, 56, 94)')
  assert.equal(formatValue('00FF00', 'HSL'), 'hsl(120, 100%, 50%)')
  assert.equal(formatValue('808080', 'HSL'), 'hsl(0, 0%, 50%)')
  assert.equal(formatValue('FF00FF', 'HSL'), 'hsl(300, 100%, 50%)')
  assert.equal(formatValue('19385E', 'HEX'), '#19385E')
})
test('Contrast is symmetric and covers the full range', () => {
  assert.equal(contrast('FFFFFF', '000000'), 21)
  assert.equal(contrast('809BCB', '809BCB'), 1)
  assert.equal(contrast('19385E', 'FCF7EF').toFixed(2), '11.13')
  assert.equal(contrast('19385E', 'FCF7EF'), contrast('FCF7EF', '19385E'))
})
for (const p of palettes) {
  test(p.title + ' contains unique exportable colors', () => {
    const json = JSON.parse(serialize(p, 'json'))
    const css = serialize(p, 'css')
    assert.equal(Object.keys(json).length, p.colors.length)
    assert.equal(new Set(Object.values(json)).size, p.colors.length)
    for (const [key, hex] of Object.entries(json)) {
      assert.match(hex, /^#[A-F0-9]{6}$/)
      assert.ok(css.includes('--' + p.id + '-' + key + ': ' + hex + ';'))
    }
  })
}
