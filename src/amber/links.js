// Centralized bridge distribution links (update store URLs after store review approval).
export const BRIDGE_REPO = 'https://github.com/weiserTelysta/cyber-amber-bridge'

export const BRIDGE_LINKS = {
  edge: `${BRIDGE_REPO}/releases/latest`, // Replace with Edge Add-ons URL once published
  chrome: `${BRIDGE_REPO}/releases/latest`, // Replace with Chrome Web Store URL once published
  github: `${BRIDGE_REPO}/releases`,
  userscript: `${BRIDGE_REPO}/releases/latest/download/cyber-amber-bridge.user.js`,
}

export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || ''
