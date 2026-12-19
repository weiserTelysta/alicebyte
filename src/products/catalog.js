// Add groups in display order. Each product links to a site path or an HTTPS URL.
// { zh: '分类', en: 'Category', products: [{ zh: '名称', en: 'Name', href: '/product' }] }
export const categories = []

export function productHref(href) {
  if (typeof href !== 'string' || /[\s\\]/u.test(href) || !/^(?:\/(?!\/)|https:\/\/[^/?#])/i.test(href)) {
    throw new TypeError('Expected a site path or HTTPS URL')
  }
  const url = new URL(href, 'https://alicebyte.com')
  if (url.username || url.password) throw new TypeError('Unexpected credentials in product link')
  return href
}
