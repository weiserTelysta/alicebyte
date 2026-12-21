import { paletteModes } from './themeStyles'

export function themeBootScript() {
  return `(function(){try{var modes=${JSON.stringify(
    paletteModes
  )};var settings=JSON.parse(localStorage.getItem('alicebyte')||'{}')||{};var linked=location.hash.slice(1);var chosen=Object.prototype.hasOwnProperty.call(modes,linked)?linked:settings.palette;if(Object.prototype.hasOwnProperty.call(modes,chosen)){var root=document.documentElement;root.dataset.palette=chosen;root.dataset.theme=modes[chosen]}}catch(error){}})()`
}

export const bodyBootScript = `(function(){try{var path=location.pathname.replace(/\\/+$/,'')||'/';var pages={'/':'home','/products':'products','/color':'color','/about':'about','/ja':'home','/ja/products':'products','/ja/color':'color','/ja/about':'about','/en':'home','/en/products':'products','/en/color':'color','/en/about':'about'};var page=pages[path]||'not-found';document.body.classList.toggle('home',page==='home');document.body.dataset.page=page}catch(error){}})()`
