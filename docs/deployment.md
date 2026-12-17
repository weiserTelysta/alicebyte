# Cloudflare 发布与回滚

本仓库直接发布到 Worker `alicebyte`，绑定 `alicebyte.com`。仅发布 `dist/`。不依赖 GitHub、数据库或持续运行的 Node 服务。域名配置位于 `wrangler.jsonc`，不要把登录文件、令牌或账号资料提交到仓库。

## 发布

在仓库根目录运行以下命令。若 Wrangler 尚未登录，先用 `npx wrangler login` 完成浏览器认证。

```sh
npx wrangler whoami
npm run check
npm run brand
npm test
npx wrangler deploy --dry-run
```

检查目标账号和域名。需要验证 Cloudflare 的路由与响应头时，用 `npx wrangler dev --local` 预览已构建的目录。确认后发布并记录 Wrangler 返回的版本 ID 和当前 Git 提交。

```sh
npm run deploy
npm run test:live
curl -I https://alicebyte.com/
curl -I https://alicebyte.com/products
curl -I https://alicebyte.com/color
curl -I https://alicebyte.com/about
```

四个入口都应返回 200。`/color/` 应跳转至 `/color`。未知路径返回自定义 404。验证浏览器地址栏直接打开色板，切换英文和深色模式后返回首页，核对彩色人物、反白字标、动效与主题。修改字体时在开发者工具核对页面实际使用的字体，必要时屏蔽 Google 域名测试回退。

## 缓存

- `/assets/` 由 Vite 写入内容哈希，可长期缓存。
- `/brand/` 和 `/art/` 使用固定路径，浏览器缓存一小时。若需要立即替换已缓存的图，请使用新文件名同步更新引用。
- HTML 跟随 Cloudflare 的默认静态资源策略。排查旧版本时同时检查 HTML 所引用的脚本名和 Worker 版本。

## 回滚

运行 `npx wrangler deployments list`，找到最近一次验证通过的版本 ID。确认目标域名后运行以下命令，替换尖括号内的内容。

```sh
npx wrangler rollback <version-id> --message "Restore verified AliceByte site"
npm run test:live
```

回滚不会改动本地 Git 工作区。若旧版本与当前测试中的选择器不一致，使用对应提交的测试并人工核对对应页面。修复源代码并重新验收后再发布。
