// Convert the OKLCH ramp once per theme so CSS, exports and contrast use identical sRGB.
export function toHex(lightness, chroma, hue) {
  const angle = (hue * Math.PI) / 180
  const a = chroma * Math.cos(angle)
  const b = chroma * Math.sin(angle)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  return linear
    .map((v) => {
      const value = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055
      return Math.round(Math.max(0, Math.min(1, value)) * 255)
        .toString(16)
        .padStart(2, '0')
    })
    .join('')
    .toUpperCase()
}

export function surfaces(hue, dark) {
  const steps = dark
    ? [
        [0.163, 0.021],
        [0.219, 0.028],
        [0.277, 0.032],
        [0.357, 0.034],
      ]
    : [
        [0.983, 0.006],
        [0.959, 0.011],
        [0.993, 0.003],
        [0.85, 0.024],
      ]
  const [background, surface, raised, border] = steps.map(([l, c]) => toHex(l, c, hue))
  return { background, surface, raised, border }
}
