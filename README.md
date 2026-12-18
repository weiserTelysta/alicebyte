# 绮境数语 AliceByte

独立软件与创意科技工作室。用 Vite 预构建四个静态页面，部署到 Cloudflare Workers Static Assets。导航直接输出为 HTML。首页动态加载 WebGL 2 模块，色板工具独立运行。

| 入口 | 功能 | 维护位置 |
|---|---|---|
| [首页](https://alicebyte.com/) | 珍珠光泽紫菀、拖转与点按、三组明暗配色 | `index.html`、`src/home/`、`src/sculpture/` |
| [产品](https://alicebyte.com/products) | 按分类展示产品。尚无产品时显示「敬请期待」 | `products.html`、`src/products/catalog.js` |
| [色板](https://alicebyte.com/color) | 紫菀、山茶、抹茶的界面配色、原色取色、对比度预览、CSS 和 JSON 导出 | `color.html`、`src/palette/` |
| [关于我们](https://alicebyte.com/about) | 工作室和爱丽丝的故事、Telysta 画廊 | `about.html`、`src/shared/inside.css` |

## 开发

在根目录使用 Node.js 与 npm。已验证 Node.js 26.15、npm 11.21。

```sh
npm ci
npm run dev
```

通过终端提供的网址打开页面。直接双击 HTML 会跳过模板、主题和字体构建。首次在新机器运行浏览器测试时，先执行 `npx playwright install chromium webkit`。

| 命令 | 用途 |
|---|---|
| `npm run format` / `npm run check` | 排版或检查代码 |
| `npm run brand` | 对照 SHA-256 核验八份品牌矢量稿 |
| `npm test` | 单元测试、构建、桌面和手机浏览器回归、断开字体 CDN 和禁用 WebGL 测试 |
| `npm run icons` | 从 Alice 头像导出网页、收藏夹和主屏幕图标 |
| `npm run posters` | 调整材质或几何后重新生成三张 WebP 静帧 |
| `npm run preview` | 本地预览最近一次构建 |
| `npm run test:live` | 对正式域名执行浏览器回归，使用模拟剪贴板 |

[维护手册](docs/maintenance.md)涵盖新增产品、页面、品牌配色与动效。[发布手册](docs/deployment.md)涵盖构建、域名验收和回滚。
