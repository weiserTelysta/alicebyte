import assert from 'node:assert/strict'
import { test } from 'node:test'
import { categories, productHref } from '../src/products/catalog.js'

test('The catalog starts empty and its link validator accepts only safe targets', () => {
  assert.deepEqual(categories, [])
  assert.equal(productHref('/product'), '/product')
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
