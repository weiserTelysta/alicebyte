# AliceByte

独立软件与创意科技工作室的[首页](https://alicebyte.com/)和[色板](https://alicebyte.com/color)。使用 Vite 构建两个静态 HTML 入口，由 Cloudflare Workers Static Assets 提供服务。正文、导航和品牌图形随 HTML 输出。色板工具使用原生 JavaScript，首页独立加载 WebGL 2 动效。

## 本地开发

在仓库根目录执行。项目使用 npm 和提交的锁文件，开发时验证的版本为 Node.js 26.15 与 npm 11.21。

```sh
npm ci
npm run dev
```

按终端显示的地址访问 `/` 和 `/color`。直接双击 HTML 会跳过共享模板和构建插件。

## 质量检查

首次在新机器上运行浏览器测试时，先执行 `npx playwright install chromium webkit`。

| 命令 | 用途 |
|---|---|
| `npm run format` | 统一 JS、CSS 和 HTML 排版 |
| `npm run check` | 只检查排版 |
| `npm run brand` | 用 SHA-256 核对五份品牌矢量稿 |
| `npm test` | 测试颜色算法、构建产物、桌面和移动端交互以及网络与图形降级 |
| `npm run posters` | 修改着色器后用 WebKit 重新生成三张 WebP 静帧 |
| `npm run preview` | 在本地预览最近一次构建 |
| `npm run test:live` | 对正式域名执行浏览器回归，使用模拟剪贴板 |

## 入口与职责

| 路径 | 内容 |
|---|---|
| `index.html`、`color.html` | 首页与色板页面。产品区暂为「敬请期待」 |
| `src/shared/` | 页头、页尾、导航、主题、语言和共享 CSS |
| `src/home/` | 首屏排版、滚动入场、主题色切换和动效加载 |
| `src/palette/` | 色板数据、色值计算、交互与导出 |
| `src/sculpture/` | 花瓣几何、材质、WebGL 绘制及指针交互 |
| `public/brand/`、`public/art/` | 品牌原稿与动效静帧 |
| `design/` | 原版 Forum 字体、授权与品牌文件校验值，不参与发布 |
| `scripts/`、`tests/` | 构建辅助脚本与回归测试 |
| `wrangler.jsonc`、`public/_headers` | 生产域名、路径处理、缓存策略 |

[维护手册](docs/maintenance.md)涵盖产品接入、字体、品牌素材与色板变更。[发布手册](docs/deployment.md)涵盖本地验收、上线和回滚。
