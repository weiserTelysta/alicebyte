// Semantic colors use six-digit sRGB like colors.js, without a leading '#'.
const lightStatus = { success: '23704F', warning: '905014', danger: 'AC3445', info: '275FA1' }
const darkStatus = { success: '88DDBB', warning: 'FFCA84', danger: 'FFA3AD', info: '96CAFF' }

const themes = {
  aster: {
    light: {
      background: 'FAFBFF',
      surface: 'EEF2FB',
      border: 'CCD6EB',
      text: '19385E',
      muted: '546482',
      accent: '4162AA',
      onAccent: 'FFFFFF',
      link: '2E549D',
    },
    dark: {
      background: '0C152B',
      surface: '172641',
      border: '354865',
      text: 'EFF4FF',
      muted: 'ACBEDB',
      accent: 'A7C6FF',
      onAccent: '10223F',
      link: 'B7D8FF',
    },
  },
  rose: {
    light: {
      background: 'FFFAF9',
      surface: 'F8EDF1',
      border: 'E5CDD8',
      text: '39283F',
      muted: '78586A',
      accent: 'A74467',
      onAccent: 'FFFFFF',
      link: '903454',
    },
    dark: {
      background: '211A2B',
      surface: '332537',
      border: '583E54',
      text: 'FFF3F0',
      muted: 'D5B9CC',
      accent: 'F4AAC4',
      onAccent: '371B2A',
      link: 'FFC1CF',
    },
  },
  matcha: {
    light: {
      background: 'FBFCF6',
      surface: 'F0F3E8',
      border: 'D0DCCA',
      text: '243F33',
      muted: '506952',
      accent: '466D45',
      onAccent: 'FFFFFF',
      link: '306247',
    },
    dark: {
      background: '101F20',
      surface: '1F3130',
      border: '3D5651',
      text: 'F1F6E9',
      muted: 'B3C9B9',
      accent: 'BCD999',
      onAccent: '1B321F',
      link: 'A2E1CB',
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
