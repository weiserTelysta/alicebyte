// Maps Bilibili official video partition IDs (tid / tid_v2) and names (tname / tname_v2)
// onto AliceByte Cyber Amber's 17 base categories and official Chinese partition labels.
// Note: Bilibili's /x/web-interface/view frequently returns empty tname/tname_v2 strings while
// still returning numeric tid and tid_v2, so we maintain local label tables for clear UI feedback.

const TID_INFO = {
  // 番剧 / 国创 (anime)
  13: ['anime', '番剧'],
  32: ['anime', '完结动画'],
  33: ['anime', '连载动画'],
  51: ['anime', '资讯'],
  152: ['anime', '官方延伸'],
  153: ['anime', '国产动画'],
  167: ['anime', '国创'],
  168: ['anime', '国产原创相关'],
  169: ['anime', '布袋戏'],
  170: ['anime', '资讯'],
  195: ['anime', '动态漫·广播剧'],

  // 动画 (douga)
  1: ['douga', '动画'],
  24: ['douga', 'MAD·AMV'],
  25: ['douga', 'MMD·3D'],
  27: ['douga', '综合'],
  47: ['douga', '短片·手书'],
  86: ['douga', '特摄'],
  210: ['douga', '手办·模玩'],
  253: ['douga', '动漫杂谈'],
  257: ['douga', '配音'],

  // 游戏 (game)
  4: ['game', '游戏'],
  17: ['game', '单机游戏'],
  19: ['game', 'Mugen'],
  65: ['game', '网络游戏'],
  121: ['game', 'GMV'],
  136: ['game', '音游'],
  171: ['game', '电子竞技'],
  172: ['game', '手机游戏'],
  173: ['game', '桌游棋牌'],

  // 鬼畜 (kichiku)
  119: ['kichiku', '鬼畜'],
  22: ['kichiku', '鬼畜调教'],
  26: ['kichiku', '音MAD'],
  126: ['kichiku', '人力VOCALOID'],
  127: ['kichiku', '教程演示'],
  216: ['kichiku', '鬼畜剧场'],

  // 舞蹈 (dance)
  129: ['dance', '舞蹈'],
  20: ['dance', '宅舞'],
  154: ['dance', '舞蹈综合'],
  156: ['dance', '舞蹈教程'],
  198: ['dance', '街舞'],
  199: ['dance', '明星舞蹈'],
  200: ['dance', '国风舞蹈'],
  255: ['dance', '手势·网红舞'],

  // 影视 / 电影 / 电视剧 / 纪录片 (film)
  181: ['film', '影视'],
  182: ['film', '影视杂谈'],
  183: ['film', '影视剪辑'],
  184: ['film', '预告·资讯'],
  85: ['film', '小剧场'],
  23: ['film', '电影'],
  145: ['film', '欧美电影'],
  146: ['film', '日本电影'],
  147: ['film', '华语电影'],
  11: ['film', '电视剧'],
  185: ['film', '国产剧'],
  187: ['film', '海外剧'],
  177: ['film', '纪录片'],
  37: ['film', '人文·历史'],
  178: ['film', '科学·探索·自然'],
  179: ['film', '军事'],
  180: ['film', '社会·美食·旅行'],
  256: ['film', '短片'],

  // 音乐 (music)
  3: ['music', '音乐'],
  28: ['music', '原创音乐'],
  29: ['music', '音乐现场'],
  30: ['music', 'VOCALOID·UTAU'],
  31: ['music', '翻唱'],
  59: ['music', '演奏'],
  130: ['music', '音乐综合'],
  193: ['music', 'MV'],
  194: ['music', '电音'],
  243: ['music', '乐评盘点'],
  244: ['music', '音乐教学'],
  265: ['music', 'AI音乐'],
  266: ['music', '音乐粉丝饭拍'],
  267: ['music', '电台'],

  // 娱乐 (ent)
  5: ['ent', '娱乐'],
  71: ['ent', '综艺'],
  137: ['ent', '明星综合'],
  241: ['ent', '娱乐杂谈'],
  242: ['ent', '粉丝创作'],
  262: ['ent', 'CP安利'],
  263: ['ent', '颜值·网红八卦'],
  264: ['ent', '娱乐资讯'],

  // 科技 (tech)
  188: ['tech', '科技'],
  95: ['tech', '数码'],
  230: ['tech', '软件应用'],
  231: ['tech', '计算机技术'],
  232: ['tech', '科工机械'],
  233: ['tech', '极客DIY'],
  259: ['tech', 'AI影像'],

  // 知识 (knowledge)
  36: ['knowledge', '知识'],
  122: ['knowledge', '野生技能协会'],
  124: ['knowledge', '社科·法律·心理'],
  201: ['knowledge', '科学科普'],
  207: ['knowledge', '财经商业'],
  208: ['knowledge', '校园学习'],
  209: ['knowledge', '职业职场'],
  228: ['knowledge', '人文历史'],
  229: ['knowledge', '设计·创意'],

  // 美食 (food)
  211: ['food', '美食'],
  76: ['food', '美食制作'],
  212: ['food', '美食侦探'],
  213: ['food', '美食测评'],
  214: ['food', '田园美食'],
  215: ['food', '美食记录'],

  // 动物圈 (pet)
  217: ['pet', '动物圈'],
  75: ['pet', '动物综合'],
  218: ['pet', '喵星人'],
  219: ['pet', '汪星人'],
  220: ['pet', '动物二创'],
  221: ['pet', '野生动物'],
  222: ['pet', '小宠异宠'],

  // 运动 (sports)
  234: ['sports', '运动'],
  163: ['sports', '运动文化'],
  164: ['sports', '健身'],
  235: ['sports', '篮球'],
  236: ['sports', '竞技体育'],
  237: ['sports', '运动综合'],
  238: ['sports', '运动教学'],
  239: ['sports', '运动精彩集锦'],
  249: ['sports', '足球'],

  // 生活 (life)
  160: ['life', '生活'],
  21: ['life', '日常'],
  138: ['life', '搞笑'],
  161: ['life', '手工'],
  162: ['life', '绘画'],
  174: ['life', '其他'],
  250: ['life', '出行'],
  251: ['life', '三农'],
  254: ['life', '亲子'],

  // 时尚 (fashion)
  155: ['fashion', '时尚'],
  157: ['fashion', '美妆护肤'],
  158: ['fashion', '穿搭'],
  159: ['fashion', '时尚潮流'],
  192: ['fashion', '仿妆cos'],
  252: ['fashion', '时尚综合'],

  // 汽车 (car)
  223: ['car', '汽车'],
  176: ['car', '汽车生活'],
  224: ['car', '汽车文化'],
  225: ['car', '汽车极客'],
  226: ['car', '智能出行'],
  227: ['car', '购车攻略'],
  240: ['car', '摩托车'],
  245: ['car', '赛车'],
  246: ['car', '改装玩车'],
  247: ['car', '新能源车'],
  248: ['car', '房车'],
  258: ['car', '汽车知识科普'],
}

// Bilibili v2 partition IDs (tid_v2) fallback table for uploads where legacy tid is absent or 0.
const TID_V2_INFO = {
  // Primary v2 channels
  1001: ['film', '影视'],
  1002: ['ent', '娱乐'],
  1003: ['music', '音乐'],
  1004: ['dance', '舞蹈'],
  1005: ['douga', '动画'],
  1006: ['douga', '绘画'],
  1007: ['kichiku', '鬼畜'],
  1008: ['game', '游戏'],
  1009: ['tech', '资讯'],
  1010: ['knowledge', '知识'],
  1011: ['knowledge', '人工智能'],
  1012: ['tech', '科技数码'],
  1013: ['car', '汽车'],
  1014: ['fashion', '时尚美妆'],
  1015: ['life', '家装房产'],
  1016: ['life', '户外潮流'],
  1017: ['sports', '健身'],
  1018: ['sports', '体育运动'],
  1019: ['life', '手工'],
  1020: ['food', '美食'],
  1021: ['life', '小剧场'],
  1022: ['life', '旅游出行'],
  1023: ['life', '三农'],
  1024: ['pet', '动物'],
  1025: ['life', '亲子'],
  1026: ['life', '健康'],
  1027: ['life', '情感'],
  1028: ['life', '生活兴趣'],
  1029: ['life', '生活经验'],
  1030: ['life', '公益'],
  1031: ['life', '搞笑'],

  // Verified common v2 sub-partitions
  2017: ['music', 'MV'],
  2023: ['music', '音乐演出'],
  2054: ['music', '音乐综合'],
  2073: ['game', '动作竞技游戏'],
  2102: ['tech', '科技数码'],
}

const TNAME_RULES = [
  [/番剧|国创|连载动画|完结动画|国产动画/i, 'anime'],
  [/MAD|MMD|手书|短片|动画|配音|特摄|综合/i, 'douga'],
  [/游戏|电竞|电子竞技|单机|网游|手游|音游|桌游|Mugen/i, 'game'],
  [/鬼畜|音MAD|人力VOCALOID/i, 'kichiku'],
  [/舞蹈|宅舞|街舞|明星舞蹈|中国舞|舞/i, 'dance'],
  [/影视|电影|电视剧|纪录片|剪辑|预告/i, 'film'],
  [/音乐|翻唱|演奏|VOCALOID|MV|乐评|电音|说唱/i, 'music'],
  [/娱乐|综艺|明星|粉丝创作/i, 'ent'],
  [/科技|数码|软件|计算机|极客|硬件|人工智能/i, 'tech'],
  [/知识|科普|社科|财经|校园|职业|野生技术/i, 'knowledge'],
  [/美食|料理|探店|吃播|测评/i, 'food'],
  [/动物|喵星人|汪星人|宠物|猫|狗|爬宠/i, 'pet'],
  [/运动|篮球|足球|健身|竞技|体育|田径/i, 'sports'],
  [/生活|搞笑|日常|手工|绘画|出行|VLOG|家居|亲子/i, 'life'],
  [/时尚|美妆|穿搭|仿妆|潮流/i, 'fashion'],
  [/汽车|赛车|改装|新能源|机车|摩托/i, 'car'],
]

function matchTname(raw) {
  const cleanName = String(raw || '').trim()
  if (!cleanName) return ''
  for (const [pattern, category] of TNAME_RULES) {
    if (pattern.test(cleanName)) return category
  }
  return ''
}

export function resolveBiliCategory({ tid = 0, tname = '', tidV2 = 0, tnameV2 = '' } = {}) {
  const numericTid = Number(tid)
  const numericTidV2 = Number(tidV2)
  const cleanTname = String(tname || '').trim()
  const cleanTnameV2 = String(tnameV2 || '').trim()

  const legacyHit = Number.isInteger(numericTid) && numericTid > 0 ? TID_INFO[numericTid] || null : null
  const v2Hit =
    Number.isInteger(numericTidV2) && numericTidV2 > 0 ? TID_V2_INFO[numericTidV2] || null : null

  let category = 'other'
  if (legacyHit) {
    category = legacyHit[0]
  } else if (v2Hit) {
    category = v2Hit[0]
  } else {
    category = matchTname(cleanTname) || matchTname(cleanTnameV2) || 'other'
  }

  const label = cleanTname || cleanTnameV2 || legacyHit?.[1] || v2Hit?.[1] || ''
  return {
    category,
    label,
    detected: category !== 'other',
  }
}

export function mapBiliCategory(tid, tname = '', tidV2 = 0, tnameV2 = '') {
  return resolveBiliCategory({ tid, tname, tidV2, tnameV2 }).category
}
