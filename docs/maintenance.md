# 站点维护

## 页面与导航

- `src/shared/pages.js` 同时决定静态构建入口与全站导航。新增顶级页面时，在根目录增加对应的 HTML 文件，填写规范网址、标题、描述，在注册表增加路径和中英文名称。导航的当前项在构建时生成。
- `vite.config.js` 将共享 head、header、footer 和主题样式写入 HTML。顶栏随内容滚动。首页首屏和顶栏共用背景，只有首页用负下边距让渐变铺到顶部。小屏菜单仅在点开时覆盖页面。
- 首页保留旧书签 `/#products` 和 `/#about`，由 `src/home/home.js` 跳转到独立页面。
- 中文正文与 `data-en` 放在同一个纯文本元素。包含图标的链接用单独的 span 包裹文案。无可见文本的按钮使用 `aria-label` 和 `data-label`。
- 添加页面后检查中英文与 320px 宽度，更新测试和 README。构建插件依赖的文件修改后若未热更新，重启开发服务。

## 产品接入

在 `src/products/catalog.js` 的 categories 中按展示顺序添加分组。下面是数据结构示意，实际接入时替换中英文名称与路径。

```js
{
  zh: '分类名',
  en: 'Category',
  products: [{ zh: '产品名', en: 'Product name', href: '/example' }]
}
```

渲染函数会转义文本、忽略空分类并检查链接，只接受站内绝对路径或 HTTPS 地址。产品详情需先有可访问的页面，目录本身不生成详情。全部分类为空时保留占位。正式上架时检查产品页链接与键盘焦点，运行目录单元测试。

## 品牌与排版

品牌矢量稿来自 AliceByte B Forum Brand Kit 的 01_Logos。页面内彩色 Alice 仅用于顶栏，Forum 矢量字标随明暗模式切换。原版字体和授权保存在 design。换稿时同步更新 `design/brand.sha256`。回顶按钮仅在滚动超过一屏时显示。

标签页使用品牌包 04_Web_Icons 的 favicon.svg（仓库内为 public/brand/aster.svg），PNG 和 ICO 回退也使用紫菀。标签图标使用独立文件名 aster-tab-v1，保留原 favicon 路径作为回退。更改图案时递增文件名版本，同步维护 scripts/icons.mjs、tests/site.mjs、src/shared/head.html 和 public/404.html 的图标链接。Safari 收藏夹和主屏幕保留彩色 Alice 头像。更换矢量原稿后运行 `npm run icons`，将生成的 PNG 和 ICO 一同提交。Apple Touch Icon 为 180 像素瓷白底正方形。主屏幕尺寸与遮罩版本在 public/site.webmanifest 中声明。

英文标题用 Marcellus，中文大标题和「绮境数语」用站酷小薇体。标题中文字集在 src/shared/head.html 内单独指定，改标题时同步更新。导航和正文用 DM Sans 与 Noto Sans SC，色值等短标签用 IBM Plex Mono。scripts/google-fonts.js 从公开模板和固定文案抽取中文正文字集。字体异步加载，CDN 不可用时回退到设备字体。

## 主题与色板

- `src/palette/colors.js` 中每套原色含十二项，按英文名、中文名、六位大写 HEX 排列。前四项用作色卡预览，英文名用于导出键。紫菀取自爱丽丝的缎带、花饰、金发和瓷白底色。绯椿取赤丹、编发和金瞳，翠庭取黄杨篱与金心茶花，夜曲取蓝灰眼眸、亚麻发色和白花墨蕊。后三组为设计转译。sample 指定原色预览的前景与背景下标，调整后需检查默认配对对比度。
- 原有 aster、rose、matcha 链接不变，新增 midnight。Aster 与 Camellia 固定浅色，Verdure 与 Nocturne 固定深色。顶栏、首页与色板共享 colors.js 的 mode，切换时由 theme.js 同步根元素属性。分享链接可用 `/#matcha` 或 `/color#rose`。URL 中的配色优先。偏好存储键为 alicebyte，只存语言和配色，忽略旧的独立明暗偏好。
- `src/palette/scale.js` 用 OKLCH 指定画布、卡片、悬浮层和边框，按通道裁切到 sRGB。roles.js 配置文字、强调色及状态色。Vite 预生成四组变量，站点、界面用途和导出共用同一份十六进制结果。调整后用测试检查实际对比度，边框只用于装饰。
- `src/palette/values.js` 负责格式转换、原色导出与不透明 sRGB 对比度。首页 samples.js 中名称切换主题，色块提示 HEX 和 OKLCH，点击复制 HEX。色板工具复制使用当前显示格式。两种视图都能按当前内容导出 CSS 或 JSON，固定以 HEX 保存。阈值按未舍入结果判断。
- 修改配色时检查着色器权重、环境光、静帧和测试。用途分组与说明在 page.js 的 roleGroups。

## 动效与验收

`src/shared/effects.js` 负责主题圆形过渡、指针高光及方向键选择。浏览器不支持 View Transitions 或系统偏好减少动态效果时直接更新。产品卡片用 ripples.svg 作为波纹遮罩，grain.svg 在产品卡和首页光影层内平铺。桌面导航保留 48px 的点击高度，柔光随悬停和键盘焦点移动。当前页由 aria-current 与字重标明。导航按四个等宽链接定位柔光，增加路由时更新 site.css 的宽度与索引规则。

`src/sculpture/petal.vert` 和 glass.frag 定义花瓣曲面、虹彩、反射与高光压缩。顶点着色器直接求曲面切线和法线，按下时由触点向两侧传递微光。renderer.js 以实例化绘制十五片花瓣。motion.js 负责指针光源、倾斜、离屏停帧和慢帧降采样。spin.js 以屏幕坐标计算同向拖转、点按步长、换色转动两瓣（48°）和松手速度，惯性按时间积分。触屏保留纵向滚动，键盘支持左右键、空格及回车。修改外观后运行 `npm run posters`，检查四张静帧的透明度及明暗背景边缘。减少动态效果、省流、WebGL 不可用和上下文丢失时应能看到静帧。

单元测试覆盖颜色转换、主题前景对比度、目录和导出。tests/site.mjs 检查四个入口、历史书签、语言与主题持久化、移动菜单、动效和下载。tests/fallback.mjs 在字体 CDN 与 WebGL 都不可用时检查四页两种语言和五种宽度。
