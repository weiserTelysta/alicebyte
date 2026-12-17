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

品牌矢量稿来自 AliceByte B Forum Brand Kit 的 01_Logos。页头使用彩色 Emblem 和按明暗切换的 Forum 矢量字标。页脚只显示版权与回顶按钮。色板中更换颜色仅作用于页面内的预览副本，原稿保持不变。确认更换品牌资产后再更新 `design/brand.sha256`。原版字体和授权保存在 design，不参与发布。

英文主标题使用 Newsreader，光学尺寸 48、字重 450，首字母和 y、t 间距单独校正。中文品牌名使用 Noto Serif SC。导航和正文使用 DM Sans 与 Noto Sans SC，内页标题使用 Manrope。首页标题通过 Google Fonts 的 text 参数按需请求，改字时同步调整 index.html。构建脚本 scripts/google-fonts.js 从公开模板和固定文案抽取汉字，超出长度预算时回退到标准字体分片。CDN 不可达时使用系统字体。

## 主题与色板

- `src/palette/colors.js` 定义三套十二色原色。每项按英文名、中文名、六位大写 HEX 排列。紫菀的前四项对应爱丽丝的缎带、紫菀、金发和瓷白底色。玫瑰、抹茶是衍生配色。英文名用于导出键，前四项顺序还用于角色取色。
- `src/palette/roles.js` 定义三套配色的明暗变体，并共享状态色。主题样式和「界面用途」导出都取自这个模块。主强调色搭配按钮文字，页面与表面搭配正文、辅助文字、链接和反馈色。边框只用于装饰性分隔。用途分组与说明在 page.js 的 roleGroups。
- `src/palette/values.js` 负责格式转换、原色导出与不透明 sRGB 对比度。复制使用当前显示格式。两个视图都能按当前内容导出 CSS 或 JSON，固定以 HEX 保存。对比度等级按未舍入结果判断。
- `src/shared/head.html` 在首屏恢复偏好，theme.js 保存语言、明暗、配色和暂停状态，存储键为 alicebyte。禁用本地存储时只能在当前页保持偏好。分享时可使用 `/#matcha` 或 `/color#matcha`，另可替换为 aster 或 rose。明确指定的配色会覆盖已保存的配色。
- 增加配色时检查着色器权重、首页渐变、静帧、取色映射和测试。当前着色器按紫菀、玫瑰、抹茶的顺序混合三种材质。

## 动效与验收

`src/sculpture/petal.vert` 和 glass.frag 分别定义花瓣曲面和细纹玻璃着色。renderer.js 以实例化绘制首版的 15 片花瓣。motion.js 负责鼠标倾斜、拖动、暂停、离屏停帧和慢帧降采样。修改外观后运行 `npm run posters` 检查三张静帧的透明度及明暗背景边缘。减少动态效果、省流、WebGL 不可用和上下文丢失时应能看到静帧。

单元测试覆盖颜色转换、主题前景对比度、目录和导出。tests/site.mjs 检查四个入口、历史书签、语言与主题持久化、移动菜单、动效和下载。tests/fallback.mjs 在字体 CDN 与 WebGL 都不可用时检查四页两种语言和五种宽度。
