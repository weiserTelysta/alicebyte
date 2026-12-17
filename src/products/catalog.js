// Add groups in display order. Each product links to a site path or an HTTPS URL.
// { zh: '分类', en: 'Category', products: [{ zh: '名称', en: 'Name', href: '/product' }] }
export const categories = []

function escape(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function link({ zh, en, href }) {
  if (typeof href !== 'string' || /[\s\\]/u.test(href) || !/^(?:\/(?!\/)|https:\/\/[^/?#])/i.test(href)) {
    throw new TypeError('Expected a site path or HTTPS URL')
  }
  const url = new URL(href, 'https://alicebyte.com')
  if (url.username || url.password) throw new TypeError('Unexpected credentials in product link')
  return `<a href="${escape(href)}"><span data-en="${escape(en)}">${escape(zh)}</span><svg class="icon"><use href="#diagonal"/></svg></a>`
}

export function renderCatalog(groups = categories) {
  const sections = groups
    .filter(({ products }) => products.length)
    .map(
      ({ zh, en, products }) =>
        `<section class="category"><h2 data-en="${escape(en)}">${escape(zh)}</h2><div class="entries">${products.map(link).join('')}</div></section>`
    )
  return sections.join('') || '<p class="upcoming" data-en="Coming soon">敬请期待</p>'
}
