import { connect } from 'cloudflare:sockets'
import type { ApiEnv } from './types'

export type MailPurpose = 'register' | 'reset'

function buildCodeEmail(purpose: MailPurpose, code: string) {
  const subject =
    purpose === 'reset' ? 'AliceByte 密码重置验证码' : 'AliceByte 账号注册验证码'
  const text =
    purpose === 'reset'
      ? `你的 AliceByte（绮境数语）密码重置验证码为：${code}（5 分钟内有效）。若非本人操作请忽略本邮件。`
      : `欢迎注册 AliceByte（绮境数语）账号，你的邮箱验证码为：${code}（5 分钟内有效）。本服务由 AliceByte / Telysta 工作室运营，若非本人操作请忽略。`
  return { subject, text }
}

async function sendViaResend(env: ApiEnv, recipient: string, subject: string, text: string) {
  if (!env.RESEND_API_KEY) throw new Error('RESEND_API_KEY missing')
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.MAIL_FROM || 'AliceByte <no-reply@alicebyte.com>',
      to: [recipient],
      subject,
      text,
    }),
  })
  if (!resp.ok) throw new Error(`Resend HTTP ${resp.status}`)
}

async function sendViaSmtp(env: ApiEnv, recipient: string, subject: string, text: string) {
  if (!env.SMTP_PASSWORD) throw new Error('SMTP_PASSWORD missing')
  const socket = connect(
    { hostname: env.SMTP_HOST, port: 465 },
    { secureTransport: 'on', allowHalfOpen: false }
  )
  void socket.closed.catch(() => {})
  const timer = setTimeout(() => {
    void socket.close().catch(() => {})
  }, 20_000)
  const reader = socket.readable.getReader()
  const writer = socket.writable.getWriter()
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  let buffer = ''

  async function reply(expected: number) {
    let count = 0
    while (true) {
      let end = buffer.indexOf('\r\n')
      while (end < 0) {
        const part = await reader.read()
        if (part.done) throw new Error('SMTP closed')
        buffer += decoder.decode(part.value, { stream: true })
        if (buffer.length > 16384) throw new Error('SMTP line too large')
        end = buffer.indexOf('\r\n')
      }
      const line = buffer.slice(0, end)
      buffer = buffer.slice(end + 2)
      if (++count > 100 || !/^\d{3}[ -]/.test(line)) throw new Error('Invalid SMTP reply')
      if (Number(line.slice(0, 3)) !== expected) throw new Error('SMTP rejected')
      if (line[3] === ' ') return
    }
  }

  async function command(line: string, expected: number) {
    await writer.write(encoder.encode(line + '\r\n'))
    await reply(expected)
  }

  try {
    await socket.opened
    await reply(220)
    await command('EHLO alicebyte.com', 250)
    await command('AUTH LOGIN', 334)
    await command(btoa(env.SMTP_USER), 334)
    await command(btoa(env.SMTP_PASSWORD), 235)
    await command(`MAIL FROM:<${env.SMTP_USER}>`, 250)
    await command(`RCPT TO:<${recipient}>`, 250)
    await command('DATA', 354)
    const encodedSubj = `=?UTF-8?B?${btoa(String.fromCharCode(...encoder.encode(subject)))}?=`
    const message = [
      `From: ${env.MAIL_FROM || `AliceByte <${env.SMTP_USER}>`}`,
      `To: <${recipient}>`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${crypto.randomUUID()}@alicebyte.com>`,
      `Subject: ${encodedSubj}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: 8bit',
      '',
      text,
      '',
      '.',
    ].join('\r\n')
    await command(message, 250)
    try {
      await command('QUIT', 221)
    } catch {}
  } finally {
    clearTimeout(timer)
    reader.releaseLock()
    writer.releaseLock()
    await socket.close().catch(() => {})
  }
}

export async function sendVerificationCode(
  env: ApiEnv,
  recipient: string,
  code: string,
  purpose: MailPurpose
): Promise<void> {
  const { subject, text } = buildCodeEmail(purpose, code)
  if (env.MAIL_PROVIDER === 'resend') {
    await sendViaResend(env, recipient, subject, text)
    return
  }
  await sendViaSmtp(env, recipient, subject, text)
}

/**
 * Best-effort security notification email (e.g. new-IP superadmin login or circuit-breaker alert).
 * Never throws so authentication/audit paths remain resilient if SMTP is temporarily unreachable.
 */
export async function sendSecurityAlert(
  env: ApiEnv,
  recipient: string,
  subject: string,
  text: string
): Promise<void> {
  if (!recipient) return
  try {
    if (env.MAIL_PROVIDER === 'resend') {
      if (!env.RESEND_API_KEY) return
      await sendViaResend(env, recipient, subject, text)
      return
    }
    if (!env.SMTP_PASSWORD) return
    await sendViaSmtp(env, recipient, subject, text)
  } catch {}
}
