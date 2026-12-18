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

function linearRGB(hex) {
  return channels(hex).map((byte) => {
    const c = byte / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
}

export function formatOKLCH(hex) {
  const [r, g, b] = linearRGB(hex)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const lightness = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bAxis = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const chroma = Math.hypot(a, bAxis)
  const hue = chroma < 0.0005 ? 0 : ((Math.atan2(bAxis, a) * 180) / Math.PI + 360) % 360
  return 'oklch(' + (100 * lightness).toFixed(1) + '% ' + chroma.toFixed(3) + ' ' + hue.toFixed(1) + ')'
}

function luminance(hex) {
  const [r, g, b] = linearRGB(hex)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a, b) {
  const x = luminance(a),
    y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

// Keep the tinted ink where possible, including the narrow mid-tone range.
export function swatchInk(hex) {
  if (contrast(hex, 'FFFFFF') >= 4.5) return 'FFFFFF'
  return contrast(hex, '10131B') >= 4.5 ? '10131B' : '000000'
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
