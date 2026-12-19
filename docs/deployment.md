# Cloudflare 发布与回滚

本仓库直接发布到 Worker `alicebyte`，绑定 `alicebyte.com`。只发布 `out/` 中的静态文件，不需要常驻 Node 服务或数据库。不要把登录文件、令牌或账号资料提交进仓库。

## 构建与本地验收

在仓库根目录运行：

```sh
node --version
npx wrangler whoami
npm run check
npm run brand
npm test
npx wrangler deploy --dry-run
```

`npm run build` 会先运行 `next build`，再自动运行 `postbuild`。`out/404.html` 必须包含 QQ nervous 图、双语说明和 `noindex`，`out/site-404.html` 不应存在；`tests/static.mjs` 会断言这一点。

需要检查 Cloudflare 的真实资源路由时启动 `npm run preview`，然后确认：

```sh
curl -I http://127.0.0.1:8787/
curl -I http://127.0.0.1:8787/en
curl -I http://127.0.0.1:8787/color/
curl -I http://127.0.0.1:8787/en/color/
curl -I http://127.0.0.1:8787/missing
```

八个规范地址都要返回 200。带末尾斜杠的地址应 307 到无斜杠版本，未知地址应返回 404 状态并显示自定义双语 404。不要添加 `single-page-application` 的 `not_found_handling` 或 catch-all 重写。

## 发布

确认 Cloudflare 账号和域名后运行：

```sh
npm run deploy
npm run test:live
curl -I https://alicebyte.com/
curl -I https://alicebyte.com/en/color
curl -I https://alicebyte.com/does-not-exist
```

发布后在线检查：中文与英文页的静态标题/描述、浏览器前进后退、语言切换保留颜色 hash、直接打开 `/en/color#matcha` 的首帧语言与主题、普通页无整页刷新、减少动态效果和禁用 WebGL 的静帧回退。修改分享图后检查 `https://alicebyte.com/og/home.png` 等四个图片均可匿名访问；更新社交平台时可能需要等待其自身缓存。微信预览不由 Open Graph 完全控制，不能只凭标签推断一定出现指定卡片。

## 缓存

- `/_next/static/*` 由 Next.js 内容哈希命名，`public/_headers` 设置为长期不可变缓存。
- `/fonts/*.woff2` 使用带内容哈希的文件名并长期不可变缓存。字体随静态资源一起发布，不依赖 Google Fonts 或其他第三方字体域名。
- `/brand/`、`/art/`、`/og/` 使用固定路径，浏览器缓存一小时并允许后台重新验证。更换图片内容时若希望立即生效，使用新文件名并同步引用。
- HTML 跟随 Cloudflare 对静态资源的默认策略。排查旧版本时同时核对 HTML 和其中引用的脚本。

## 回滚

```sh
npx wrangler deployments list
npx wrangler rollback <version-id> --message "Restore verified AliceByte site"
npm run test:live
```

回滚只切换线上版本，不改本地 Git 工作区。若旧版本与当前测试选择器不一致，使用对应提交的测试和人工核对。修复源代码并重新验收后再发布。
