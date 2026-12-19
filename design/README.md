# 源素材与派生文件

这个目录不进入网站构建产物，是品牌与角色图的源素材区。

- `brand-kit/`：`AliceByte_B_Forum_Brand_Kit` 的原始归档，包含 Logo SVG/PNG、印刷矢量、Forum 字体及 OFL 授权、品牌规范 PDF 和 Web 图标。保留原文件名与授权文本。
- `characters/`：两张用户提供的 QQ 角色原图。网站中的响应式 AVIF、WebP 和 PNG 由 `scripts/illustrations.mjs` 从这里生成到 `public/art/qq/`。
- `Forum-Regular.ttf`、`OFL.txt`、`brand.sha256`：迁移前已存在的品牌字体与运行时 SVG 校验记录。
- `brand-kit.sha256`：所有归档源文件的 SHA-256，用于发现误改或缺失。

运行 `npm run brand` 同时校验运行时品牌 SVG、品牌包和角色原图。品牌名称、人物及字体的正式商用授权范围仍须独立核查；随附的 OFL 只解决 Forum 字体授权。

网站只发布 `public/brand/` 中的选定 SVG、`public/art/` 中的静帧和 QQ 图，以及 `public/og/` 中的四张分享卡片。分享图由 `npm run social` 从品牌 SVG 生成；不要把整份 PDF、EPS 或字体原稿移进 `public/`。
