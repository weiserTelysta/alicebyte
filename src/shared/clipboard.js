// A blocked clipboard still leaves the exact value available for manual copying.
export async function copyText(value, label) {
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    window.prompt(label, value)
    return false
  }
}
