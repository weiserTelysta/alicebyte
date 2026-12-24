// Test-only mail adapter storing verification codes in globalThis for deterministic integration tests.
export async function sendVerificationCode(_env, recipient, code, purpose) {
  globalThis.__lastMail = { recipient, code, purpose }
}

export async function sendSecurityAlert(_env, recipient, subject, detail) {
  globalThis.__lastSecurityAlert = { recipient, subject, detail }
}
