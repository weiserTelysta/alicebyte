import assert from 'node:assert/strict'
import { test } from 'node:test'
import { categories, productHref } from '../src/products/catalog.js'

test('The catalog lists Cyber Amber under creative-tools and validates safe targets', () => {
  assert.ok(categories.length >= 1)
  const firstGroup = categories[0]
  assert.equal(firstGroup.id, 'creative-tools')
  const amber = firstGroup.products.find((p) => p.id === 'cyber-amber')
  assert.ok(amber)
  assert.equal(amber.routeKey, 'cyberAmber')
  assert.equal(amber.nativeTransition, true)
  assert.equal(productHref('/products/cyber-amber'), '/products/cyber-amber')
  assert.equal(productHref('https://example.org/?a=1&b=2'), 'https://example.org/?a=1&b=2')
})

test('Unsafe or malformed product links fail during the build', () => {
  for (const href of [
    'javascript:alert(1)',
    '//other.example',
    '/\\other.example',
    'https://',
    'https://foo@bar.test',
  ])
    assert.throws(() => productHref(href), TypeError)
})
