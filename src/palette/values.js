function channels(hex) {
  return hex.match(/../g).map((pair) => parseInt(pair, 16))
}

export function formatValue(hex, format) {
  if (format === 'HEX') return '#' + hex
  const rgb = channels(hex)
  if (format === 'RGB') return 'rgb(' + rgb.join(', ') + ')'

  const [r, g, b] = rgb.map((n) => n / 255)
  const high = Math.max(r, g, b)
  const low = Math.min(r, g, b)
  const difference = high - low
  const lightness = (high + low) / 2
  const saturation = difference ? difference / (1 - Math.abs(2 * lightness - 1)) : 0
  let angle = 0
  if (difference) {
    if (high === r) angle = (g - b) / difference
    else if (high === g) angle = (b - r) / difference + 2
    else angle = (r - g) / difference + 4
  }
  const hue = Math.round(angle * 60 + 360) % 360
  return 'hsl(' + hue + ', ' + Math.round(saturation * 100) + '%, ' + Math.round(lightness * 100) + '%)'
}

function luminance(hex) {
  const [r, g, b] = channels(hex).map((byte) => {
    const c = byte / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a, b) {
  const x = luminance(a),
    y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

export function serialize(palette, format) {
  const values = palette.colors.map(([name, , hex]) => [
    name.toLowerCase().replaceAll(' ', '-'),
    '#' + hex,
  ])
  if (format === 'json') return JSON.stringify(Object.fromEntries(values), null, 2) + '\n'
  const declarations = values.map(([key, value]) => '  --' + palette.id + '-' + key + ': ' + value + ';')
  return ':root {\n' + declarations.join('\n') + '\n}\n'
}
