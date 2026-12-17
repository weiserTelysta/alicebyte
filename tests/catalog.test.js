import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderCatalog } from '../src/products/catalog.js'

const group = { zh: '工具', en: 'Tools', products: [] }
const item = { zh: '名称', en: 'Name', href: '/product' }

test('Empty catalogs and empty groups show only the placeholder', () => {
  const empty = '<p class="upcoming" data-en="Coming soon">敬请期待</p>'
  assert.equal(renderCatalog([]), empty)
  assert.equal(renderCatalog([group]), empty)
})

test('Product links keep display order and escape dynamic markup', () => {
  const other = { zh: '<工具>', en: '"A&B"', href: 'https://example.org/?a=1&b=2' }
  const html = renderCatalog([group, { ...group, products: [item, other] }])
  assert.equal(html.match(/<section/g).length, 1)
  assert.ok(html.includes('<h2 data-en="Tools">工具</h2>'))
  assert.ok(html.includes('<a href="/product"><span data-en="Name">名称</span>'))
  assert.ok(html.includes('href="https://example.org/?a=1&amp;b=2"'))
  assert.ok(html.includes('<span data-en="&quot;A&amp;B&quot;">&lt;工具&gt;</span>'))
  assert.ok(html.indexOf('/product') < html.indexOf('https://example.org'))
})

test('Unsafe or malformed links fail during the build', () => {
  for (const href of [
    'javascript:alert(1)',
    '//other.example',
    '/\\other.example',
    'https://',
    'https://foo@bar.test',
  ]) {
    assert.throws(() => renderCatalog([{ ...group, products: [{ ...item, href }] }]), TypeError)
  }
})
