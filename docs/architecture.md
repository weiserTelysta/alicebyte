# 架构与边界

## 结果形态

这是 Next.js 的静态导出站，不是把所有页面装进一个 HTML 的单页应用：

- `output: 'export'` 在构建时生成八个页面的完整 HTML；不依赖运行中的 Node 服务。
- 同一语言内用 `next/link` 做客户端导航；中英文之间切换会跨两个 Root Layout，浏览器整页加载一次。
- 不新增数据库、CMS、动态接口、Server Actions 或运行时渲染。产品、文案和颜色在构建时固定。
- 所有规范页面地址不带末尾斜杠。中文保留老地址，英文在 `/en` 下。

## 路由与双语

`src/site/routes.js` 是路径、导航、标题、描述和语言对应关系的唯一来源。`app/(zh)/` 与 `app/(en)/en/` 下是两套很薄的页面入口，它们把 `locale` 传给相同的页面视图。

两个 Root Layout 共用 `src/site/RootDocument.jsx`，但分别输出静态的 `<html lang="zh-CN">` 和 `<html lang="en">`。页面正文从构建时就使用目标语言，不在客户端替换 `data-en` 文案，不把语言存进 localStorage。语言按钮是普通链接，切换时保留主题色板 hash；整页加载会重置色板页没写入 URL 的临时选项，这是接受的行为。

元数据由 `src/site/seo.js` 的 `pageMetadata()` 生成：自指 canonical、`zh-CN`/`en`/`x-default`、本地化标题与描述、`og:locale`、Twitter 卡片和分享图。`app/sitemap.js` 输出八个 URL 及 `xhtml:link`，`app/robots.js` 指向站点地图。二者都显式使用 `dynamic = 'force-static'`。

## 样式隔离

共享的 `src/shared/site.css` 只承担通用变量、排版、按钮、头尾和全局状态。页面自己的样式使用 `home.module.css`、`palette.module.css`、`inside.module.css`，根节点加对应的模块 `root` 类。

Next.js 的全局 CSS 在客户端导航后不会卸载；原来的 `home.css`、`palette.css`、`inside.css` 与共享样式有同名选择器，因此不能直接作为路由级全局 CSS 引入。模块规则用 `.root` 限定，跨边界的状态用明确的 `:global(...)`。项目用 CSS Modules 隔离选择器，不依赖加载顺序，也不需要 React 水合后再补样式。

`<body>` 不接收 React 的 `className`。`body.home` 和 `body[data-page]` 由 body 顶部的同步内联脚本在首次绘制前设置，同一语言内切页时由 `BrowserBridge` 的 `useLayoutEffect` 在绘制前维护。这避免了根布局不知道子路由，以及 React 重渲染洗掉手动类名的问题。主题的根元素属性同样在 head 中提前写入。

## 状态与 URL

- `localStorage.alicebyte` 只保存 `{ palette }`，继续使用原有键名和颜色 id。旧的 `lang` 字段不再读取，下一次写入偏好时自然消失。
- `src/site/browserState.js` 持有全局配色状态。显式配色的 hash 优先于保存值；非法 hash 被忽略。初始偏好还由首屏前的内联脚本写入根元素，避免主题闪烁。
- 色板 tab 用原生 `history.pushState`，已有色板 hash 的普通主题切换用 `history.replaceState`。写入时传回当前 `history.state`，保留 Next.js 的路由状态。这里不调用 `router.replace`，也不经过 Next 的路由滚动。
- `pushState`/`replaceState` 不触发 `hashchange`，所以 hash 写入后会主动通知订阅者；`hashchange` 和 `popstate` 用来同步前进后退。语言按钮同时订阅当前 hash 并在点击时读取 `location.hash`，因此刚切换色板后立即换语言也不会带旧值。
- 旧的 `/#products`、`/#about`（以及 `/en` 下等价 hash）由一次性 `router.replace` 转到页面，避免后退返回旧 hash 后再次被送走。`#top` 保持原生锚点行为。
- 普通路由的滚动优先使用 Next.js App Router 自带行为，不维护额外的滚动状态机。新页面回到顶部、浏览器前进后退恢复位置都由实际浏览器测试验证。色板 hash 不触发回顶。

## 动效与资源生命周期

主题揭示继续用 `document.startViewTransition`：先记录指针或键盘触发的位置与半径，在回调中同步写根属性和 CSS 变量，并用 `flushSync` 提交会影响快照的 React 状态。不支持 View Transitions 或系统偏好减少动态效果时立即更新。普通页面切换不额外加过渡动画。

首页紫菀在可见、未减少动态效果且未省流时动态导入 `src/sculpture/motion.js`。WebGL 实例返回 `destroy()`：离开首页会取消帧循环、移除事件、断开观察器并释放 GPU 资源。新增动画监听或观察器时必须挂到同一生命周期，不能遗留后台 `requestAnimationFrame`。

字体全部从 `public/fonts/` 自托管，通过 `src/fonts/*.css` 的标准 `@font-face` 声明加载，不再请求 Google Fonts，也没有靠 `media="print"` 延迟切换的样式表。原字体的字体名、字重范围、显示策略和 unicode-range 保持不变，所以换字体来源不改变排版。

空闲时预取同语言的产品和关于页面。其余同语言链接在悬停、键盘聚焦、触摸时由 BrowserBridge 调用 router.prefetch，节流网络和省流模式除外。保留 prefetch={false} 防止首屏提前加载所有工具。纯静态路由使用 60 秒客户端复用时间，首访请求期间立即给出轻微的退场反馈，路由就绪即开始入场。跨语言整页加载，色板 hash 不做路由切换。

品牌原稿放在不发布的 `design/`；`public/` 只放运行所需文件。响应式 QQ 图、分享图和海报都由脚本从源素材生成，避免手工修改派生物。部署目录是 `out/`，`_next/static` 使用内容哈希和不可变缓存。

## 404 与静态部署

两个本地化布局各自提供 `not-found.jsx` 和 `error.jsx`。Cloudflare 对未知 URL 返回的最终 `out/404.html` 来自专用静态路由 `app/(fallback)/site-404/page.jsx`：`npm run postbuild` 在 Next 导出结束后用 `out/site-404.html` 覆盖它并删除临时的公开路径。脚本会检查双语文案、noindex 和 QQ 图，防止误用 Next 的默认 404。

`wrangler.jsonc` 使用 `out`、`html_handling: "drop-trailing-slash"`、`not_found_handling: "404-page"`。不要改成 `single-page-application`：那会让未知路径以 200 返回首页，破坏真实 404 和 SEO。未知地址的 404 页是双语、noindex 的静态文档。

## 明确不做

不增加 `/zh/...` 镜像，不添加运行时重写或动态产品路由，不引入 CSS 框架，不把页面合并成一个文件，不通过客户端抓取替换 SSG 内容，也不为了框架纯度过早重写已经通过视觉基线验证的颜色与动效算法。
