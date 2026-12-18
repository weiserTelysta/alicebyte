import { surfaces } from './scale.js'
// Semantic colors use six-digit sRGB like colors.js, without a leading '#'.
const lightStatus = { success: '23704F', warning: '905014', danger: 'AC3445', info: '275FA1' }
const darkStatus = { success: '88DDBB', warning: 'FFCA84', danger: 'FFA3AD', info: '96CAFF' }

const themes = {
  aster: {
    ...lightStatus,
    ...surfaces(265, false),
    text: '19385E',
    muted: '546482',
    accent: '4162AA',
    onAccent: 'FAFBFD',
    link: '2E549D',
  },
  rose: {
    ...lightStatus,
    ...surfaces(30, false),
    text: '422533',
    muted: '755262',
    accent: 'A3384A',
    onAccent: 'FAFBFD',
    link: '923448',
  },
  matcha: {
    ...darkStatus,
    ...surfaces(185, true),
    text: 'F3F7F8',
    muted: 'ADBDC6',
    accent: 'C5EAA3',
    onAccent: '112318',
    link: 'ADDCC8',
  },
  midnight: {
    ...darkStatus,
    ...surfaces(275, true),
    text: 'F0F4FF',
    muted: 'ADB9D2',
    accent: 'BEB8FF',
    onAccent: '0C1831',
    link: 'C4D5FF',
  },
}
export function getRoles(paletteId) {
  return Object.hasOwn(themes, paletteId) ? themes[paletteId] : themes.aster
}

export function serializeRoles(roles, format) {
  const entries = Object.entries(roles).map(([role, hex]) => [role, '#' + hex])
  if (format === 'json') return JSON.stringify(Object.fromEntries(entries), null, 2) + '\n'
  const properties = entries.map(([role, value]) => {
    const key = role.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
    return '  --' + key + ': ' + value + ';'
  })
  return ':root {\n' + properties.join('\n') + '\n}\n'
}
