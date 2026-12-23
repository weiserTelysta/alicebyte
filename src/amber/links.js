// Centralized bridge distribution links (official AliceByte direct mirror + GitHub Releases).
// Update edge/chrome URLs once store listings pass review.
export const BRIDGE_REPO = 'https://github.com/weiserTelysta/cyber-amber-bridge'

export const BRIDGE_LINKS = {
  edge: '/api/releases/cyber-amber-bridge-chromium.zip', // Replace with Edge Add-ons URL once published
  chrome: '/api/releases/cyber-amber-bridge-chromium.zip', // Replace with Chrome Web Store URL once published
  github: `${BRIDGE_REPO}/releases`,
  userscript: '/api/releases/cyber-amber-bridge.user.js',
  chromiumZip: '/api/releases/cyber-amber-bridge-chromium.zip',
  firefoxZip: '/api/releases/cyber-amber-bridge-firefox.zip',
}

export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || ''
