# 站点维护

## 页面、路由与双语

`src/site/routes.js` 同时提供导航顺序、中文/英文标题、描述、路径和语言互指。新增顶级页面时：

1. 在 `routes` 增加页面键、`segment`、两种语言的导航名、title 和 description。
2. 在 `app/(zh)/` 和 `app/(en)/en/` 下各建一个很薄的页面入口，调用 `pageMetadata(key, locale)` 和共享页面组件。
3. 两个 Root Layout 的导航由路由表自动生成；页面内链接一律用 `localizedPath(key, locale)`，不要手写 `/en`。
4. 文案放入 `src/site/content.js`（或页面自己的数据模块），不要再用 `data-en` 运行时改字。英文描述要人工确认，不能直接复用中文。
5. 新增路由必须有静态 HTML、canonical、`hreflang`、`x-default`、分享图；更新 `tests/routes.test.js`、`tests/static.mjs` 并运行全套测试。

`x-default` 固定指向中文。英文 URL 始终是 `/en/...`，中文不加 `/zh` 前缀；超链接和规范 URL 不带末尾斜杠。中英文各用 Root Layout。语言按钮是普通链接，切语言会整页加载并保留当前 hash；不要把它改成一个 Next 客户端路由，否则 `html lang` 无法随首帧正确变化。

### 产品

在 `src/products/catalog.js` 的 `categories` 按显示顺序添加：

```js
{
  zh: '分类名',
  en: 'Category',
  products: [{ zh: '产品名', en: 'Product name', href: '/example' }]
}
```

`productHref()` 只允许站内绝对路径或 HTTPS，并拒绝凭据和协议相对地址。目录和两个语言的页面都读取同一份数据。全部分类为空时显示「敬请期待 / Coming soon」。正式上架前先有可访问的详情页面；新页面也走静态路由和元数据生成器。

## 样式

- 全站通用样式在 `src/shared/site.css`；页面自有样式必须是 `*.module.css`。共享 CSS 一旦加载不会因 Next 客户端导航而卸载，不要再从页面入口直接引入新的“路由全局 CSS”。
- 页面主元素带模块 `root` 类。规则用 `.root ...` 限定；元素选择器也必须挂在 `.root` 下。跨样式边界的状态显式写成 `:global(...)`，例如 `.root :global(.theme-open)` 或 `:global(html[lang='en']) .root ...`。
- CSS Modules 也会哈希 id。需要给 React 组件里的固定 id 写样式时使用 `:root :global(#save)` 这类写法，不能直接写 `#save`。类名若保持 DOM 原样也要显式 `:global(.glass)`。
- 页面需要访问 body 时，用 `body[data-page='…']`；首页仍是 `body.home`。这些属性和类由 `BrowserBridge` 的首屏同步脚本与 `useLayoutEffect` 维护，`before` 根布局的 `<body>` 不要加动态 `className`——React 重渲染可能清掉手动类名。改首屏或路由标记时同时更新 `src/site/bootScripts.js`、`BrowserBridge.jsx` 和测试。
- 不要只凭一个截图判断重构结果。直接打开页面与先去别的页面再客户端切回来，用户看到的样式和换行都应一致。`tests/site.mjs` 会比较关键计算样式。

## 主题、颜色和 hash

- `src/palette/colors.js` 的四组原色与展示顺序是色板、首页色块和导出文件的共同数据。`src/palette/roles.js` 决定界面角色；`src/palette/scale.js` 生成 OKLCH 画布、卡片、悬浮层和边框。不要把 `:root[data-palette]` 的生成逻辑搬到组件里。
- 当前配色由 `src/site/browserState.js` 管理，保存在 `localStorage.alicebyte = {"palette":"…"}`。语言由 URL 决定，不再保存。
- 合法色板 hash 优先于本地保存值，非法 hash 不生效。色板 tab 用 `history.pushState` 写 hash，普通主题切换用 `history.replaceState`；写历史时传入当前 `history.state`，保留 Next 的路由状态。不要调用 `router.replace` 修改纯 hash，否则会把颜色状态交给 Next 的路由和滚动逻辑。
- `pushState` 不触发 `hashchange`。所有写入都通过统一函数发通知；语言切换链接同时订阅 hash 和点击时实时读取。新增改变 hash 的入口也要走同一个控制器。
- 色板页的视图、格式、对比度选择只在组件内存在，离开页面或切语言后按新页面重置。不要顺手把它们持久化。

## 动效与构建脚本

- 首页 WebGL 只在需要时动态导入。`motion.js` 的 `animate()` 必须返回 `destroy()`；新增的 `ResizeObserver`、`IntersectionObserver`、DOM 监听和计时器都必须在销毁时清理。`renderer.js` 要释放 buffer、program 和上下文，点按和换色逻辑集中在 `spin.js`。
- 普通导航不增加切换动画。主题揭示保留根属性 + CSS 变量 + `startViewTransition`，回调内用 `flushSync`；减少动态效果时直接更新。不要改成靠普通 React 状态提交决定过渡画面。
- 站内 `next/link` 显式 `prefetch={false}`，色板工具和首页 WebGL 才不会被默认路由预取提前拉到其他页面。若之后要开启性能优化，先测网络记录再按空闲或悬停做选择性预取。
- 改着色器后运行 `npm run posters` 生成四张回退静帧并检查透明度。源码在 `src/sculpture/shaders.js`，同时供 Next 和海报用的 Vite 渲染页读取。
- 主题或色板调整后运行颜色、角色、静态样式、浏览器和回退测试。首页主题图在选中时换源，首屏主图保持高优先级。

## 赛博琥珀

- 产品页和赛博琥珀页的 `Cross-Origin-Embedder-Policy` 必须是 `require-corp`，同时发送 `Cross-Origin-Opener-Policy: same-origin`；`public/_headers`、`tests/server.mjs` 与 API 的 wasm 响应要同步。不要改回 `credentialless`：Safari 不支持它，`crossOriginIsolated` 会变成 `false`，`SharedArrayBuffer` 不可用，ffmpeg.wasm 只能跑单线程。
- 赛博琥珀页左上角的品牌 Logo 是当前语言下本页面的链接（例如 `/en/products/cyber-amber`），不要再指回首页。社区区的多级 CSS Grid 都需要用 `minmax(0, 1fr)` / `min-width: 0` 封锁 `min-width: auto` 的 min-content 传播：否则窄屏筛选栏、以及任一张长标题卡片都会把整列撑宽，并在标题右端硬切（Chrome 与 Safari 都会复现）。

## 字体、图标和图片

字体全部自托管在 `public/fonts/`，CSS 声明在 `src/fonts/`，由 `npm run fonts` 生成。脚本从 `content.js`、`routes.js` 与 `palette/colors.js` 收集当前语言实际会出现的汉字，分别生成中英文 `Noto Sans SC` 字集；还保留英文页会渲染的中文颜色名和品牌字样。新增或修改中文文案后必须重新运行 `npm run fonts`，否则新字会回退到系统字体。运行后检查 `src/fonts/` 中 CSS 引用到的 WOFF2 文件都存在并提交；授权文本在 `public/fonts/licenses/`。不要改回 Google Fonts 的异步样式表，也不要换成会改变字体名或回退度量的加载方式。

展示字 ZCOOL XiaoWei 只包含原版本的品牌标题字符。不要“顺手”扩充这个子集，否则原本由宋体回退显示的标题字形会变化。

`design/brand-kit/` 是原始品牌包，`design/characters/` 是 QQ 原图。运行 `npm run illustrations` 重生成 `public/art/qq/` 的 512/1024 AVIF、WebP、PNG；`npm run social` 重生成 `public/og/` 四张 1200×630 图；`npm run icons` 重生成页面图标。不要直接在 `public/` 手改由脚本生成的图片。`npm run brand` 校验运行时品牌 SVG 以及归档源的 SHA-256。

标签页图标使用带瓷白圆角底板的 Aster 徽章，并在元数据中引用带版本号的 `aster-tab-v2.*`；不要直接改回透明的 `brand/aster.svg`。若要改图标外观，递增版本号并同步 `src/site/seo.js` 和浏览器回归测试，避免旧缓存继续显示上一版。

## 404、SEO 和发布

`app/sitemap.js`、`app/robots.js` 必须保留 `export const dynamic = 'force-static'`。每页 metadata 使用 `pageMetadata()`，不要手写重复 canonical/hreflang。

未知 URL 的 `out/404.html` 不来自 Next 的默认页：`app/(fallback)/site-404/page.jsx` 生成临时页面，`npm run postbuild` 覆盖到 `out/404.html` 并删除临时路由文件。修改 404 文案或图片后检查 `tests/static.mjs` 的标记，不要删掉后处理。

`wrangler.jsonc` 必须保持 `directory: "./out"`、`html_handling: "drop-trailing-slash"`、`not_found_handling: "404-page"`。不要设置 SPA fallback。发布检查、缓存和回滚见[发布手册](deployment.md)。
