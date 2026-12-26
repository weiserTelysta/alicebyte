export const GUIDE_KEYS = ['guideBiliGif', 'guideWechat1mb', 'guideBiliMp4']

export const guideContent = {
  guideBiliGif: {
    zh: {
      kicker: '使用指南 · B 站转 GIF',
      h1: 'B 站视频不下载整片，怎么按秒在线转 GIF？',
      lead: '传统做法需要先把几百 MB 的整段视频下载下来，再用剪辑软件裁切并上传到在线转码站。AliceByte 赛博琥珀通过 DASH 分片索引，只读取你选中的几秒视频流，全程在浏览器本地完成高压缩 GIF 制作。',
      cta: '打开赛博琥珀立即制作',
      secondaryCta: '浏览社区琥珀陈列',
      stepsHeading: '3 步完成精准切片',
      steps: [
        {
          title: '安装只读桥接扩展（仅 <100KB）',
          desc: '在 Chrome 应用商店或 Microsoft Edge 商店一键安装 AliceByte Cyber Amber Bridge，用于从你自己的浏览器网络按字节范围读取 B 站视频片段。',
        },
        {
          title: '粘贴 B 站链接 / BV 号并设定起止秒数',
          desc: '支持完整视频链接、b23.tv 短链、带 ?t= 的空降链接或纯 BV 号。输入起止分秒（如 00:40 – 00:45），在同一视频上微调时间还会自动复用本地分片缓存。',
        },
        {
          title: '选择清晰度档位并在本地导出',
          desc: '480p 适合评论区与表情包，640p 均衡清晰，720p 质量优先保留全 256 色。生成后支持裁切画面、压缩至 1MB/2MB，或一键导出原画 MP4 / 动态 WebP / APNG。',
        },
      ],
      faqHeading: '常见问题',
      faqs: [
        {
          q: '为什么不用下载整段 B 站视频？',
          a: 'B 站 DASH 视频流内置 ISO BMFF sidx 分片索引。赛博琥珀先读取几 KB 的索引头定位目标秒数所在的字节区间，再通过 HTTP Range 请求仅拉取对应的 1~3 个分片，流量消耗不到整片的 1%。',
        },
        {
          q: '我的视频片段或账号信息会上传到服务器吗？',
          a: '不会。切片拉取与 ffmpeg.wasm 调色板编码 100% 在你的浏览器本地内存中完成，服务器不接触视频流也不保存你的 B 站 Cookie。',
        },
        {
          q: '手机端或没有装扩展可以使用吗？',
          a: '可以。点击「本地视频」直接选取手机相册、录屏或电脑里的 MP4 / MKV / MOV / WebM / FLV 文件，同样支持本地零拷贝裁剪与 GIF / MP4 导出。',
        },
      ],
      relatedHeading: '更多实用指南',
    },
    en: {
      kicker: 'Guide · Bilibili to GIF',
      h1: 'How to Convert Bilibili Videos to GIF Without Downloading the Full File',
      lead: 'Instead of downloading a multi-hundred-megabyte video and uploading it to a third-party server, AliceByte Cyber Amber reads the DASH byte index to fetch only your target seconds and encodes crisp GIFs 100% locally in your browser.',
      cta: 'Open Cyber Amber Studio',
      secondaryCta: 'Explore Community Gallery',
      stepsHeading: '3 Steps to Precision Slicing',
      steps: [
        {
          title: 'Install the lightweight read-only bridge (<100 KB)',
          desc: 'Add AliceByte Cyber Amber Bridge from the Chrome Web Store or Microsoft Edge Add-ons so your own browser can fetch exact DASH byte ranges.',
        },
        {
          title: 'Paste any Bilibili URL, b23.tv short link, or BV ID',
          desc: 'Pick your exact start and end seconds. Adjusting timestamps on the same video reuses the local DASH segment cache to skip redundant downloads.',
        },
        {
          title: 'Choose a preset and export locally',
          desc: 'Pick 480p for compact chat stickers, 640p for balanced clarity, or 720p for quality-first 256-color output. Trim, crop, shrink under 1 MB, or export MP4 / WebP / APNG.',
        },
      ],
      faqHeading: 'Frequently Asked Questions',
      faqs: [
        {
          q: 'How does it avoid downloading the full video?',
          a: 'Cyber Amber parses the ISO BMFF sidx segment index box (a few kilobytes) and issues targeted HTTP Range requests for only the GOP segments covering your chosen seconds.',
        },
        {
          q: 'Is my video or Bilibili account uploaded to a server?',
          a: 'Never. Both range fetching and ffmpeg.wasm two-pass palette encoding run strictly inside your local browser memory.',
        },
        {
          q: 'Can I convert local videos without the extension?',
          a: 'Yes. Use the Local Video mode to drop MP4, MKV, MOV, WebM, FLV, or screen recordings directly from desktop or mobile.',
        },
      ],
      relatedHeading: 'More Guides',
    },
    ja: {
      kicker: 'ガイド · Bilibili 動画 GIF 変換',
      h1: 'Bilibili 動画を丸ごとダウンロードせず、秒単位で GIF に変換する方法',
      lead: '数百 MB の動画を全部保存して外部サーバーへアップロードする必要はありません。AliceByte サイバーアンバーは DASH インデックスから指定の数秒だけを取得し、ブラウザ内で完全にローカル変換します。',
      cta: 'サイバーアンバーを開く',
      secondaryCta: 'コミュニティ展示を見る',
      stepsHeading: '3 ステップで切り出し完了',
      steps: [
        {
          title: '軽量・読み取り専用ブリッジを導入（100KB 未満）',
          desc: 'Chrome ウェブストアまたは Microsoft Edge アドオンから AliceByte Cyber Amber Bridge を追加します。',
        },
        {
          title: '動画 URL / b23.tv / BV 番号と開始・終了秒を入力',
          desc: '同じ動画で時間範囲を調整するときはローカルの DASH セグメントキャッシュを再利用し、再ダウンロードを省略します。',
        },
        {
          title: '画質プリセットを選んでローカル書き出し',
          desc: '軽量な 480p、標準の 640p、高画質 256 色の 720p から選択可能。切り抜きや 1MB 以下圧縮、原画質 MP4・アニメ WebP・APNG 出力にも対応します。',
        },
      ],
      faqHeading: 'よくある質問',
      faqs: [
        {
          q: 'なぜ動画全体をダウンロードしなくて済むのですか？',
          a: 'DASH 形式の sidx ボックスから秒単位のバイト位置を解析し、必要な数秒分だけを HTTP Range リクエストで取得するためです。',
        },
        {
          q: '動画やアカウント情報はサーバーに送信されますか？',
          a: 'いいえ。取得も ffmpeg.wasm による GIF 変換もすべてお使いのブラウザ内で完結します。',
        },
        {
          q: '拡張機能なしでもローカル動画を変換できますか？',
          a: 'はい。ローカル動画モードで MP4 / MKV / MOV / WebM などの画面録画や保存済み動画をそのまま変換できます。',
        },
      ],
      relatedHeading: 'その他のガイド',
    },
  },
  guideWechat1mb: {
    zh: {
      kicker: '使用指南 · 微信表情包压缩',
      h1: '微信表情包超过 1MB 怎么压缩？清晰流畅的 GIF 体积控制指南',
      lead: '很多人在把视频转成 GIF 后发现体积动辄 5~10 MB，根本发不进微信自定义表情。掌握「帧率 + 分辨率 + 调色板色数」三要素，用赛博琥珀一键逼近 1MB 红线，不糊不卡顿。',
      cta: '去赛博琥珀一键压至 1MB',
      secondaryCta: '查看高压缩社区成品',
      stepsHeading: '3 步把动图压进 1MB',
      steps: [
        {
          title: '优先选 480p 轻量斗图档（10fps · 128 色）',
          desc: '手机聊天窗口里表情包显示宽度极小，480p 搭配 10fps 与 128 色自适应调色板，相比默认 720p 可直接省下 60%~75% 体积。',
        },
        {
          title: '用「微调」裁剪掉多余留白与黑边',
          desc: 'GIF 体积与画面像素面积直接相关。裁掉视频上下黑边或聚焦人物面部表情，能在不牺牲清晰度的前提下大幅缩小文件。',
        },
        {
          title: '点击「压至 1MB 微信表情」自动逼近',
          desc: '如果成品仍在 1MB 以上，赛博琥珀内置闭环自适应求解器，会优先收缩调色板色数与抖动噪点，再微调尺寸和帧率，稳定压入 1MB 内。',
        },
      ],
      faqHeading: '常见问题',
      faqs: [
        {
          q: '为什么 5 秒原画 MP4 只有 1.5 MB，转成 GIF 却有 8 MB？',
          a: 'MP4（H.264）使用帧间运动压缩，相邻帧只存画面变化；而 1989 年的 GIF 标准几乎每帧都独立存储 256 色位图，且抖动噪点会破坏 LZW 压缩率。如果不需要发表情包，可以直接点「更多格式 → 原画 MP4 / 动态 WebP」。',
        },
        {
          q: '压缩到 1MB 以下会不会糊成马赛克？',
          a: '赛博琥珀在压体积时优先降低背景抖动噪点与冗余色数（256→128→96→64），尽量保住主体轮廓锐度，3~5 秒表情包在 1MB 内依然清晰自然。',
        },
        {
          q: '微信和 QQ 聊天直接发送，用动态 WebP 还是 GIF？',
          a: '添加到微信自定义表情或评论区斗图建议坚持用 GIF（兼容性 100%）；如果是本地留存、个人博客或追求极致小体积真彩动图，可以在「更多格式」里选择动态 WebP。',
        },
      ],
      relatedHeading: '更多实用指南',
    },
    en: {
      kicker: 'Guide · <1 MB GIF Compression',
      h1: 'How to Compress Animated GIFs Under 1 MB Without Losing Clarity',
      lead: 'Raw video-to-GIF conversions often balloon to 5–10 MB and exceed chat or WeChat sticker limits. Learn how Cyber Amber combines smart palette reduction, dithering control, and cropping to fit under 1 MB cleanly.',
      cta: 'Compress a GIF in Cyber Amber',
      secondaryCta: 'Browse Community Gallery',
      stepsHeading: '3 Steps to Fit Under 1 MB',
      steps: [
        {
          title: 'Start with the 480p compact preset (10 fps · 128 colors)',
          desc: 'Chat stickers render small on mobile screens. Using 480p with 10 fps and a 128-color palette cuts file size by 60–75% immediately.',
        },
        {
          title: 'Crop away unused margins in Trim & Crop',
          desc: 'GIF LZW size scales directly with pixel area. Trimming black bars or focusing tightly on the reaction preserves sharpness while slashing bytes.',
        },
        {
          title: 'Use the one-click Shrink < 1 MB solver',
          desc: 'If the GIF is still above 1 MB, Cyber Amber’s closed-loop solver reduces palette noise first before stepping down dimensions, guaranteeing convergence.',
        },
      ],
      faqHeading: 'Frequently Asked Questions',
      faqs: [
        {
          q: 'Why is a 5-second GIF much larger than an MP4?',
          a: 'H.264 MP4 uses modern inter-frame motion compression, while GIF89a stores mostly full intra-frame bitmaps with LZW compression that suffers from dithering noise. For non-sticker sharing, try Animated WebP or Source MP4 in More Formats.',
        },
        {
          q: 'Does shrinking under 1 MB ruin image sharpness?',
          a: 'Our solver lowers dithering entropy and palette colors before reducing width, keeping character outlines crisp for 3–5 second reaction clips.',
        },
        {
          q: 'Should I export GIF or Animated WebP?',
          a: 'Use GIF for universal chat sticker and comment-section compatibility; use Animated WebP when you want 24-bit color at 60–80% smaller size.',
        },
      ],
      relatedHeading: 'More Guides',
    },
    ja: {
      kicker: 'ガイド · 1MB 以下 GIF 圧縮',
      h1: 'GIF を 1MB 以下に圧縮してもくっきり見せる方法',
      lead: '動画から作った GIF が 5〜10 MB に膨らみ、チャットや WeChat スタンプの上限を超えてしまうことがあります。サイバーアンバーの 480p 軽量設定と自動圧縮で、画質を保ちつつ 1MB 以内に収める手順です。',
      cta: 'サイバーアンバーで 1MB 圧縮を試す',
      secondaryCta: 'コミュニティ作品を見る',
      stepsHeading: '1MB 以下に収める 3 ステップ',
      steps: [
        {
          title: '480p 軽量プリセット（10fps・128 色）を選ぶ',
          desc: 'スマホのチャット欄では横幅が小さいため、480p・10fps・128 色パレットにするだけで容量を 60〜75% 削減できます。',
        },
        {
          title: '「微調整」で余白や黒帯を切り抜く',
          desc: 'GIF 容量はピクセル面積に比例します。表情や見せ場に寄せて切り抜くことで、解像感を保ったまま軽量化できます。',
        },
        {
          title: '「1MB 以下へ」で自動収束させる',
          desc: '1MB を超えた場合は、ディザリングノイズと色数を優先的に抑えてから解像度を微調整する閉ループ最適化で確実に 1MB 以内へ収めます。',
        },
      ],
      faqHeading: 'よくある質問',
      faqs: [
        {
          q: 'なぜ 5 秒の MP4 より GIF の方がずっと重いのですか？',
          a: 'MP4 (H.264) はフレーム間の動き差分だけを圧縮しますが、GIF は 1 枚ずつ 256 色画像として保存するためです。スタンプ用途以外は「他の形式」から原画質 MP4 やアニメ WebP も選べます。',
        },
        {
          q: '1MB 以下にすると画質が大きく劣化しませんか？',
          a: '背景の細かなディザノイズを先に減らして輪郭を残すため、3〜5 秒のリアクション GIF なら 1MB 以内でもくっきり再生されます。',
        },
        {
          q: 'GIF とアニメ WebP はどう使い分ければいいですか？',
          a: 'チャットスタンプやコメント欄での確実な再生には GIF、ブログ掲載や高画質・超軽量保存にはアニメ WebP がおすすめです。',
        },
      ],
      relatedHeading: 'その他のガイド',
    },
  },
  guideBiliMp4: {
    zh: {
      kicker: '使用指南 · 原画 MP4 片段截取',
      h1: 'B 站视频怎么只截取几秒原画 MP4？无需下载整片的精准导出方法',
      lead: '想保存 B 站视频里的 5 秒高光镜头用于本地留存、聊天转发或二次剪辑，却不想下载整部几十分钟的原片？赛博琥珀支持按秒拉取 DASH 片段，并以原分辨率视觉无损 H.264 帧级精准导出原画 MP4。',
      cta: '打开赛博琥珀截取原画 MP4',
      secondaryCta: '浏览社区琥珀陈列',
      stepsHeading: '3 步导出原画 MP4 片段',
      steps: [
        {
          title: '粘贴 B 站链接并设定需要截取的秒数区间',
          desc: '输入视频链接或 BV 号，用分段输入框精确指定起止时间（例如 01:12 – 01:18），先点击制作完成精准切片与预览。',
        },
        {
          title: '如需裁切画面，可在「微调」中框选区域',
          desc: '无论是否裁切画面，导出均采用原分辨率视觉无损 H.264（CRF 18、yuv420p）帧级精准编码，起止帧与 GIF 严格一致，避免关键帧错位导致的前后多出画面。',
        },
        {
          title: '点击「更多格式 ▾」选择原画 MP4（或动态 WebP / APNG）',
          desc: '默认按钮下载高压缩 GIF，点旁边的「更多格式」即可一键导出原画 MP4、24-bit 真彩动态 WebP 或无损 APNG，同一段切片复用本地缓存无需重新拉取。',
        },
      ],
      faqHeading: '常见问题',
      faqs: [
        {
          q: '原画 MP4 导出会降低原视频的分辨率吗？',
          a: '不会。导出保持 100% 原始分辨率，并以高码率视觉无损 H.264（CRF 18、yuv420p）逐帧精准裁切输出，1080p 源片导出即为 1080p 原画 MP4，且全平台播放器都能准确从指定首帧起播。',
        },
        {
          q: '为什么 B 站导出的原画 MP4 没有声音？',
          a: '赛博琥珀桥接层设计为严格只拉取视频轨（完全跳过音频轨），以把流量压到最低并契合无声动图切片定位；如果是上传本地视频文件截取原画 MP4，则会保留原音频轨。',
        },
        {
          q: '改时间重新截取时还要全部重新下载吗？',
          a: '同一视频 15 分钟内启用本地分片缓存：子区间（如 40-50 秒改成 42-47 秒）0 字节重拉，扩窗（如 40-45 秒扩到 40-50 秒）只增量拉取缺的那几秒。',
        },
      ],
      relatedHeading: '更多实用指南',
    },
    en: {
      kicker: 'Guide · Original MP4 Clip Extraction',
      h1: 'How to Extract Original-Quality MP4 Clips from Bilibili by Seconds',
      lead: 'Need just a 5-second highlight from a 40-minute Bilibili video for local archiving or editing? Cyber Amber fetches only your target seconds via DASH ranges and exports a frame-accurate, original-resolution H.264 MP4 locally.',
      cta: 'Extract an MP4 Clip in Cyber Amber',
      secondaryCta: 'Explore Community Gallery',
      stepsHeading: '3 Steps to Export Source MP4',
      steps: [
        {
          title: 'Paste the Bilibili link and choose exact start/end seconds',
          desc: 'Enter the video URL or BV ID, pick your exact window (e.g., 01:12–01:18), and generate the local slice preview.',
        },
        {
          title: 'Optional: trim or crop inside Trim & Crop',
          desc: 'Exports use frame-accurate, visually lossless H.264 (CRF 18, yuv420p) at 100% original resolution so start and end frames match the GIF exactly with no keyframe pre-roll bleed.',
        },
        {
          title: 'Open More Formats ▾ and select Source MP4',
          desc: 'Download GIF remains the default button, while More Formats lets you export Source MP4, 24-bit Animated WebP, or lossless APNG directly from the cached slice.',
        },
      ],
      faqHeading: 'Frequently Asked Questions',
      faqs: [
        {
          q: 'Does Source MP4 downscale my video?',
          a: 'No. Exports keep 100% source resolution using visually lossless H.264 (CRF 18, yuv420p) with frame-accurate trimming, so 1080p stays 1080p and plays cleanly in every player.',
        },
        {
          q: 'Does the exported MP4 include audio?',
          a: 'Bilibili DASH slices intentionally fetch video-only tracks to keep bandwidth minimal; local uploaded video files preserve their original audio track when exporting Source MP4.',
        },
        {
          q: 'What if I adjust the time window slightly?',
          a: 'Same-video segments stay cached in memory for 15 minutes: narrowing a range requires zero extra network bytes, and expanding only fetches the missing segments.',
        },
      ],
      relatedHeading: 'More Guides',
    },
    ja: {
      kicker: 'ガイド · 原画質 MP4 切り出し',
      h1: 'Bilibili 動画から数秒だけ原画質 MP4 を切り出す方法',
      lead: '長尺の Bilibili 動画から 5 秒のハイライトだけをローカル保存・再編集用に抜き出したいとき、動画全体を落とす必要はありません。サイバーアンバーなら指定秒数だけを取得し、フレーム単位で正確な原画質 H.264 MP4 を書き出せます。',
      cta: 'サイバーアンバーで原画質 MP4 を切り出す',
      secondaryCta: 'コミュニティ展示を見る',
      stepsHeading: '3 ステップで原画質 MP4 を保存',
      steps: [
        {
          title: 'Bilibili の URL と開始・終了秒を指定',
          desc: 'URL または BV 番号を貼り付けて秒数（例: 01:12–01:18）を指定し、スライスを生成します。',
        },
        {
          title: '必要に応じて「微調整」でトリミング',
          desc: '切り抜きの有無にかかわらず、元の解像度を 100% 維持した視覚的無劣化 H.264 (CRF 18・yuv420p) でフレーム単位に正確に書き出すため、前後に余計な映像が混ざりません。',
        },
        {
          title: '「他の形式 ▾」から「原画質 MP4」を選択',
          desc: 'GIF 保存の隣にある「他の形式」メニューから、原画質 MP4・アニメ WebP・APNG をローカルキャッシュから即座に書き出せます。',
        },
      ],
      faqHeading: 'よくある質問',
      faqs: [
        {
          q: '原画質 MP4 の書き出しで解像度は落ちますか？',
          a: 'いいえ。元の解像度を維持したまま視覚的無劣化の H.264 (CRF 18・yuv420p) でフレーム単位に正確に切り出すため、1080p の元映像はそのまま 1080p の MP4 として出力されます。',
        },
        {
          q: '音声は含まれますか？',
          a: 'Bilibili の DASH 切り出しは通信量削減のため映像トラックのみを取得します。ローカル動画ファイルから切り出す場合は元の音声トラックも保持されます。',
        },
        {
          q: '秒数を少し変えてやり直すたびに再ダウンロードされますか？',
          a: '同じ動画は 15 分間ローカルにセグメントキャッシュを保持するため、範囲内なら 0 バイト、拡張時は不足分だけを差分取得します。',
        },
      ],
      relatedHeading: 'その他のガイド',
    },
  },
}
