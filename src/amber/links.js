// Centralized bridge distribution links. The Edge and Chrome listings are not
// public yet (Partner Center still shows "In review"), so every install button
// resolves to a self-hosted package. The version query busts the one-hour cache
// of an older release without changing the release file name.
export const BRIDGE_REPO = 'https://github.com/weiserTelysta/cyber-amber-bridge'
export const BRIDGE_VERSION = '1.0.3'

const release = (file) => `/api/releases/${file}?v=${encodeURIComponent(BRIDGE_VERSION)}`

export const BRIDGE_LINKS = {
  chromium: release('cyber-amber-bridge-chromium.zip'),
  firefox: release('cyber-amber-bridge-firefox.zip'),
  github: `${BRIDGE_REPO}/releases`,
  userscript: release('cyber-amber-bridge.user.js'),
}

export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || ''
