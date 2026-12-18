import { surfaces } from './scale.js'
// Semantic colors use six-digit sRGB like colors.js, without a leading '#'.
const lightStatus = { success: '23704F', warning: '905014', danger: 'AC3445', info: '275FA1' }
const darkStatus = { success: '88DDBB', warning: 'FFCA84', danger: 'FFA3AD', info: '96CAFF' }

const themes = {
  aster: {
    light: {
      ...surfaces(265, false),
      text: '19385E',
      muted: '546482',
      accent: '4162AA',
      onAccent: 'FAFBFD',
      link: '2E549D',
    },
    dark: {
      ...surfaces(267, true),
      text: 'F0F4FF',
      muted: 'ADB9D2',
      accent: 'ABC6FF',
      onAccent: '0C1831',
      link: 'B7D8FF',
    },
  },
  rose: {
    light: {
      ...surfaces(30, false),
      text: '422533',
      muted: '755262',
      accent: 'A3384A',
      onAccent: 'FAFBFD',
      link: '923448',
    },
    dark: {
      ...surfaces(330, true),
      text: 'FFF7FB',
      muted: 'C8B8CD',
      accent: 'FFA9AD',
      onAccent: '371B2A',
      link: 'FFBFB3',
    },
  },
  matcha: {
    light: {
      ...surfaces(111, false),
      text: '243F33',
      muted: '506952',
      accent: '416438',
      onAccent: 'FAFBFD',
      link: '306247',
    },
    dark: {
      ...surfaces(220, true),
      text: 'F3F7F8',
      muted: 'ADBDC6',
      accent: 'C5EAA3',
      onAccent: '112318',
      link: 'ADDCC8',
    },
  },
}

export function getRoles(paletteId, dark = false) {
  const theme = Object.hasOwn(themes, paletteId) ? themes[paletteId] : themes.aster
  return dark ? { ...theme.dark, ...darkStatus } : { ...theme.light, ...lightStatus }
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
