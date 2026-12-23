# AliceByte API & Moderation Console (`alicebyte-api`)

独立承载 AliceByte 账号体系、赛博琥珀社区投稿与去偏滚动热榜、版权反馈以及 `/alicebyte-console` 审核管理台的 Cloudflare Worker。数据库与对象存储与 TelystaBlog 完全物理隔离。

## 首次上线与数据保护部署步骤

### 1. 创建独立 D1 数据库与双 R2 存储桶

```sh
cd /Users/weiser/Code/AliceByte/workers/api
npm ci

# 1) 创建 D1 数据库并把输出的 database_id 填入 wrangler.jsonc
npx wrangler d1 create alicebyte

# 2) 创建双 R2 桶（私有暂存桶绝对不绑公开域名！）
npx wrangler r2 bucket create alicebyte-media-staging
npx wrangler r2 bucket create alicebyte-media-public
```

### 2. 配置 R2 公开 CDN 域与自托管 `ffmpeg.wasm` 核心

1. 在 Cloudflare Dashboard 将 `alicebyte-media-public` 绑定自定义域 **`media.alicebyte.com`**；
2. 为 `media.alicebyte.com` 配置 CORS 策略（允许 `https://alicebyte.com` `GET`/`HEAD`，暴露 `Content-Length`）及自定义响应头 `Cross-Origin-Resource-Policy: cross-origin`；
3. 为 `media.alicebyte.com/amber/*` 配置 WAF 防盗链规则（拒绝非空且非 `alicebyte.com` 的恶意热链 Referer）；
4. 上传超过 25 MiB 的 `ffmpeg-core.wasm` 二进制到公开 R2（同源 JS worker 已随静态站点部署在 `alicebyte.com/vendor/ffmpeg/`）：

```sh
cd /Users/weiser/Code/AliceByte
npm run ffmpeg:assets
npx wrangler r2 object put alicebyte-media-public/vendor/ffmpeg/mt/ffmpeg-core.wasm \
  --file .work/r2-vendor/vendor/ffmpeg/mt/ffmpeg-core.wasm \
  --content-type application/wasm \
  --cache-control "public, max-age=31536000, immutable"
npx wrangler r2 object put alicebyte-media-public/vendor/ffmpeg/st/ffmpeg-core.wasm \
  --file .work/r2-vendor/vendor/ffmpeg/st/ffmpeg-core.wasm \
  --content-type application/wasm \
  --cache-control "public, max-age=31536000, immutable"
```

### 3. 免费邮箱收发配置

- **免费收信（关于页 & 版权下架联系）**：在 Cloudflare `alicebyte.com` 控制台开启 **Email Routing（完全免费）**，将 `weiser@alicebyte.com` 转发至你的 `weiser@telysta.com`。
- **发信（6 位验证码）**：
  - 默认零配置复用腾讯企业邮 SMTP（写入 Secret `SMTP_PASSWORD`）；
  - 若希望 \$0 升级为 `@alicebyte.com` 同域发信，可注册 Resend 免费档（3,000 封/月），在 Cloudflare 配免费 SPF/DKIM/DMARC 记录后将 `MAIL_PROVIDER` 改为 `"resend"`、`MAIL_FROM` 改为 `"AliceByte <no-reply@alicebyte.com>"`，并写入 Secret `RESEND_API_KEY`。

### 4. 配置密钥、安全备份并迁移 D1

```sh
cd /Users/weiser/Code/AliceByte/workers/api

# 生成随机 32 字节以上密钥（切勿写入源码或 Git，换机前私下妥善备份）
openssl rand -hex 32 | npx wrangler secret put AUTH_PEPPER
openssl rand -hex 32 | npx wrangler secret put VOTE_PEPPER
openssl rand -hex 32 | npx wrangler secret put IMP_PEPPER
npx wrangler secret put SMTP_PASSWORD
npx wrangler secret put TURNSTILE_SECRET

# 每次远端迁移前先以 077 权限备份 D1 快照到忽略目录
mkdir -p ../../.tmp && chmod 700 ../../.tmp
(umask 077; npx wrangler d1 export alicebyte --remote --output ../../.tmp/alicebyte-before-migration.sql)

# 执行增量迁移并部署
npx wrangler d1 migrations apply alicebyte --remote
npm run check && npm test && npm run deploy
```
