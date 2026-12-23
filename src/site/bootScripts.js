import { localeOrder, localizedPath, routes } from './routes'
import { paletteModes } from './themeStyles'

export function themeBootScript() {
  return `(function(){try{var modes=${JSON.stringify(
    paletteModes
  )};var settings=JSON.parse(localStorage.getItem('alicebyte')||'{}')||{};var linked=location.hash.slice(1);var chosen=Object.prototype.hasOwnProperty.call(modes,linked)?linked:settings.palette;if(Object.prototype.hasOwnProperty.call(modes,chosen)){var root=document.documentElement;root.dataset.palette=chosen;root.dataset.theme=modes[chosen]}}catch(error){}})()`
}

const pageMap = Object.fromEntries(
  routes.flatMap((route) =>
    localeOrder.map((locale) => [localizedPath(route.key, locale), route.bodyPage || route.key])
  )
)

export const bodyBootScript = `(function(){try{var path=location.pathname.replace(/\\/+$/,'')||'/';var pages=${JSON.stringify(
  pageMap
)};var page=pages[path]||'not-found';document.body.classList.toggle('home',page==='home');document.body.dataset.page=page}catch(error){}})()`
