// Centralized bridge distribution links.
// Official Microsoft Edge Add-ons Store and Chrome Web Store are both live.
// Self-hosted packages mirror the latest signed GitHub release with ?v= cache-busting.
export const BRIDGE_REPO = 'https://github.com/weiserTelysta/cyber-amber-bridge'
export const BRIDGE_VERSION = '1.0.5'
export const EDGE_STORE_URL =
  'https://microsoftedge.microsoft.com/addons/detail/fahjoggkgpceialpjihglkglmfpakcnd'
export const CHROME_STORE_ID = 'adhhjdhhbpdkflmldnlheaeiilggilfg'
export const CHROME_STORE_URL =
  'https://chromewebstore.google.com/detail/alicebyte-cyber-amber-bri/adhhjdhhbpdkflmldnlheaeiilggilfg'

const release = (file) => `/api/releases/${file}?v=${encodeURIComponent(BRIDGE_VERSION)}`

export const BRIDGE_LINKS = {
  edgeStore: EDGE_STORE_URL,
  chromeStore: CHROME_STORE_URL,
  chromium: release('cyber-amber-bridge-chromium.zip'),
  firefox: release('cyber-amber-bridge-firefox.zip'),
  github: `${BRIDGE_REPO}/releases`,
  userscript: release('cyber-amber-bridge.user.js'),
}

export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || ''
