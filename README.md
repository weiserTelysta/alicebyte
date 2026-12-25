# 绮境数语 AliceByte

独立软件与创意科技工作室官网：[alicebyte.com](https://alicebyte.com)。使用 Next.js App Router 全静态导出：构建时生成完整的中英日三语 HTML，访问后在语言版本内进行不刷新整页的客户端导航。

主打在线工具：**[AliceByte 赛博琥珀（Cyber Amber）— B站视频在线切片转 GIF 工具](https://alicebyte.com/products/cyber-amber)**（纯浏览器本地 `ffmpeg.wasm` 压制，不下载整片）。

## 页面

| 页面         | 中文                            | 英文                               | 日文                               | 维护位置                      |
| ------------ | ------------------------------- | ---------------------------------- | ---------------------------------- | ----------------------------- |
| 首页         | `/`                             | `/en`                              | `/ja`                              | `src/home/`、`src/sculpture/` |
| 产品         | `/products`                     | `/en/products`                     | `/ja/products`                     | `src/products/`               |
| 赛博琥珀工坊 | `/products/cyber-amber`         | `/en/products/cyber-amber`         | `/ja/products/cyber-amber`         | `src/amber/`                  |
| 琥珀陈列     | `/products/cyber-amber/gallery` | `/en/products/cyber-amber/gallery` | `/ja/products/cyber-amber/gallery` | `src/amber/`                  |
| 专题与热度榜 | `/products/cyber-amber/zones`   | `/en/products/cyber-amber/zones`   | `/ja/products/cyber-amber/zones`   | `src/amber/`                  |
| 色板         | `/color`                        | `/en/color`                        | `/ja/color`                        | `src/palette/`                |
| 关于         | `/about`                        | `/en/about`                        | `/ja/about`                        | `app/*/about/page.jsx`        |

每个页面都有独立的 title、description、canonical、Open Graph 图片和互指的 `hreflang`。中/英/日三语各有一个 Root Layout，切换语言会整页加载一次；同一语言内导航不刷新文档。社区接口、`/alicebyte-console/` 管理台以及 `/g/:id`、`/z/:slug` 边缘 SSR 位于 `workers/api/`（Cloudflare Workers + D1 + R2）。主题和色板 hash 的行为见[维护手册](docs/maintenance.md)。

## 开发

使用 Node.js 22 与 npm。当前验证环境为 Node.js 22.23.5、npm 10.9.9。

```sh
npm ci
npm run dev
```

开发服务器不执行静态 404 后处理和 Wrangler 静态资源路由。验收构建产物时使用：

```sh
npm run build
npm run preview
```

| 命令                               | 用途                                                               |
| ---------------------------------- | ------------------------------------------------------------------ |
| `npm run format` / `npm run check` | 格式化或检查代码与文档                                             |
| `npm run build`                    | `next build` 静态导出到 `out/`，随后运行 404 后处理                |
| `npm run preview`                  | 用 Wrangler 本地预览 `out/` 的静态资源和路由                       |
| `npm test`                         | 单元测试、构建、静态 HTML/SEO、桌面与移动浏览器、字体与 WebGL 回退 |
| `npm run test:live`                | 对正式域名执行浏览器回归                                           |
| `npm run illustrations`            | 从 `design/characters/` 生成 QQ 图的响应式 AVIF、WebP、PNG         |
| `npm run fonts`                    | 重新下载并生成本地自托管字体、字集 CSS 与授权文件                  |
| `npm run social`                   | 从品牌矢量稿生成 1200×630 分享图（含赛博琥珀）                     |
| `npm run posters`                  | 从真实 WebGL 渲染器重新生成四张紫菀静帧                            |
| `npm run icons`                    | 从 Aster 与 Alice 原稿生成标签页、收藏夹和主屏幕图标               |
| `npm run brand`                    | 校验运行时品牌矢量稿以及品牌包、QQ 源素材的校验和                  |

[架构说明](docs/architecture.md)记录已锁定的边界和取舍；[维护手册](docs/maintenance.md)说明新增页面、修改主题和动效的方法；[发布手册](docs/deployment.md)记录 Cloudflare 规则、验收与回滚。
