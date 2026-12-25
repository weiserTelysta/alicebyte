export interface RateLimitBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

export interface ApiEnv {
  DB: D1Database
  STAGING_BUCKET: R2Bucket
  PUBLIC_BUCKET: R2Bucket
  ASSETS: Fetcher
  AUTH_LIMITER?: RateLimitBinding
  VOTE_LIMITER?: RateLimitBinding
  UPLOAD_LIMITER?: RateLimitBinding
  SITE_ORIGIN: string
  MEDIA_PUBLIC_BASE: string
  ADMIN_EMAIL: string
  MAIL_PROVIDER: 'smtp' | 'resend'
  SMTP_HOST: string
  SMTP_USER: string
  MAIL_FROM: string
  TURNSTILE_ENABLED: string
  TURNSTILE_SITE_KEY?: string
  AUTH_PEPPER: string
  VOTE_PEPPER: string
  IMP_PEPPER: string
  SMTP_PASSWORD?: string
  RESEND_API_KEY?: string
  TURNSTILE_SECRET?: string
  CF_ZONE_ID?: string
  CF_PURGE_TOKEN?: string
  INDEXNOW_KEY?: string
}

export interface UserRecord {
  id: string
  public_uid: number
  email: string
  display_name: string
  avatar_key?: string | null
  role: 'user' | 'trusted' | 'admin' | 'superadmin'
  status: 'active' | 'suspended' | 'deleted'
  daily_upload_limit?: number
  password_hash?: string
  credential_version: number
  email_verified_at: number
  created_at: number
  updated_at: number
  last_login_at: number | null
}
