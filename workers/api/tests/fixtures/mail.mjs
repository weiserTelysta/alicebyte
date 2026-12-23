// Test-only mail adapter storing verification codes in globalThis for deterministic integration tests.
export async function sendVerificationCode(_env, recipient, code, purpose) {
  globalThis.__lastMail = { recipient, code, purpose }
}
