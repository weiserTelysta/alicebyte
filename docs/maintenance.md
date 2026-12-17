# 站点维护

## 修改文案和导航

1. 首个产品发布时，在 `index.html` 中替换 `#products .upcoming`。保留 `id="products"`，它同时被导航和首屏按钮引用。把新样式放进 `src/home/home.css`。
2. 中英文文案放在同一文本元素。元素正文是中文，`data-en` 是英文。带图标的链接应把翻译放在独立的 `span` 上，因为翻译逻辑会替换文本。无文字的按钮同时设置 `aria-label` 与 `data-label`。
3. 在 `src/shared` 修改共享头尾。Vite 在构建阶段展开 HTML 引用。增加页面时，把 HTML 文件加入 `vite.config.js` 的构建入口并补充导航及独立的 canonical 地址。
4. `src/shared/site.js` 将语言和明暗偏好存入浏览器本地的 `alicebyte` 项。禁用存储时，单页切换仍可用。

## 品牌和字体

使用 AliceByte B Forum Brand Kit 的 `01_Logos` 目录。导航和页脚用 Horizontal，关于区用 Primary，深色主题使用各自的 White 版。花饰原稿 AliceByte_Aster_Color.svg 在站内名为 `aster.svg`。Forum 字标已转为曲线，不依赖在线字体。原稿不经过轮廓简化或自动描摹。每次更新素材后同时检查彩色与反白版本。确认新稿后可运行 `shasum -a 256 public/brand/*.svg > design/brand.sha256` 更新基线。

首页大标题使用 Manrope，英文界面使用 DM Sans，中文使用 Noto Sans SC。共享 head 中的 Google Fonts 请求异步加载，在字体可用前由系统字体显示文本。浏览器会访问 fonts.googleapis.com 和 fonts.gstatic.com。构建脚本 `scripts/google-fonts.js` 只从公开页面和固定色板文案提取汉字并去重，控制字体体积。若新增了动态中文来源，请同步更新字符来源。请求过长时回退到 Google 提供的标准字体分片。

## 色板

- `src/palette/colors.js` 是颜色名称和数值的来源。每行按英文名、中文名和六位大写 HEX 排列，不带井号。英文名同时决定导出的键名。修改后验证导出文件中的键是否保持兼容。
- 紫菀前四项来自品牌原稿。玫瑰与抹茶是本站扩展配色。可以分享 `/color#aster`、`/color#rose` 或 `/color#matcha`。
- 前景和背景初始选用第 1、4 项。色带取第 6、7、8、3 项。调换顺序时检查 `src/home/home.js` 和 `src/palette/page.js`。
- `values.js` 独立计算色值与不透明 sRGB 对比度。等级由未舍入的比值判断。复制遵循当前显示格式，CSS 与 JSON 统一导出原始 HEX。
- 当前三种材质对应着色器的三个权重。增加新主题时同步改动材质权重、首页渐变、主题按钮和静帧生成脚本。给新主题增加测试。

## 立体紫菀

`petal.vert` 生成一瓣的曲面并按实例旋转，`glass.frag` 根据视线、法线和材质权重计算亮带与边缘。网格密度位于 `renderer.js`。时间、拖动、滚动、帧间平滑和可见性由 `motion.js` 控制。离屏和切到后台时暂停绘制。连续慢帧触发降采样。

修改几何或材质后运行 `npm run posters`，检查透明背景、浅色与深色边缘、三组配色和首帧方向。静帧来自同一着色器。省流模式、减少动态效果、WebGL 不可用或上下文丢失时页面使用静帧。

## 验收范围

- `tests/colors.test.js` 校验代表性色值、对比度和三套导出数据。
- `tests/site.mjs` 检查 Chromium 桌面和 WebKit 手机尺寸下的导航、品牌图、拖动、主题、语言、色板和文件下载。剪贴板由测试替身接收，防止覆盖真实内容。
- `tests/fallback.mjs` 屏蔽 Google Fonts 并禁用 WebGL，在中英两种语言、两个页面和五种宽度下检查横向溢出及首屏重叠。浏览器模拟无法覆盖全部实机 GPU 和网络环境。
