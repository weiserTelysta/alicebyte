// Maps Bilibili official video partition IDs (tid) and names (tname)
// onto AliceByte Cyber Amber's 17 base categories.

const TID_TO_CATEGORY = {
  // 番剧 / 国创 (anime)
  13: 'anime',
  32: 'anime',
  33: 'anime',
  51: 'anime',
  152: 'anime',
  153: 'anime',
  167: 'anime',
  168: 'anime',
  169: 'anime',
  170: 'anime',
  195: 'anime',

  // 动画 (douga)
  1: 'douga',
  24: 'douga',
  25: 'douga',
  27: 'douga',
  47: 'douga',
  86: 'douga',
  210: 'douga',
  253: 'douga',
  257: 'douga',

  // 游戏 (game)
  4: 'game',
  17: 'game',
  19: 'game',
  65: 'game',
  121: 'game',
  136: 'game',
  171: 'game',
  172: 'game',
  173: 'game',

  // 鬼畜 (kichiku)
  119: 'kichiku',
  22: 'kichiku',
  26: 'kichiku',
  126: 'kichiku',
  127: 'kichiku',
  216: 'kichiku',

  // 舞蹈 (dance)
  129: 'dance',
  20: 'dance',
  154: 'dance',
  156: 'dance',
  198: 'dance',
  199: 'dance',
  200: 'dance',
  255: 'dance',

  // 影视 / 电影 / 电视剧 / 纪录片 (film)
  181: 'film',
  182: 'film',
  183: 'film',
  184: 'film',
  85: 'film',
  23: 'film',
  145: 'film',
  146: 'film',
  147: 'film',
  11: 'film',
  185: 'film',
  187: 'film',
  177: 'film',
  37: 'film',
  178: 'film',
  179: 'film',
  180: 'film',
  256: 'film',

  // 音乐 (music)
  3: 'music',
  28: 'music',
  29: 'music',
  30: 'music',
  31: 'music',
  59: 'music',
  130: 'music',
  193: 'music',
  194: 'music',
  243: 'music',
  244: 'music',
  265: 'music',
  266: 'music',
  267: 'music',

  // 娱乐 (ent)
  5: 'ent',
  71: 'ent',
  137: 'ent',
  241: 'ent',
  242: 'ent',
  262: 'ent',
  263: 'ent',
  264: 'ent',

  // 科技 (tech)
  188: 'tech',
  95: 'tech',
  230: 'tech',
  231: 'tech',
  232: 'tech',
  233: 'tech',

  // 知识 (knowledge)
  36: 'knowledge',
  122: 'knowledge',
  124: 'knowledge',
  201: 'knowledge',
  207: 'knowledge',
  208: 'knowledge',
  209: 'knowledge',
  228: 'knowledge',
  229: 'knowledge',

  // 美食 (food)
  211: 'food',
  76: 'food',
  212: 'food',
  213: 'food',
  214: 'food',
  215: 'food',

  // 动物圈 (pet)
  217: 'pet',
  75: 'pet',
  218: 'pet',
  219: 'pet',
  220: 'pet',
  221: 'pet',
  222: 'pet',

  // 运动 (sports)
  234: 'sports',
  163: 'sports',
  164: 'sports',
  235: 'sports',
  236: 'sports',
  237: 'sports',
  238: 'sports',
  239: 'sports',
  249: 'sports',

  // 生活 (life)
  160: 'life',
  21: 'life',
  138: 'life',
  161: 'life',
  162: 'life',
  174: 'life',
  250: 'life',
  251: 'life',
  254: 'life',

  // 时尚 (fashion)
  155: 'fashion',
  157: 'fashion',
  158: 'fashion',
  159: 'fashion',
  192: 'fashion',
  252: 'fashion',

  // 汽车 (car)
  223: 'car',
  176: 'car',
  224: 'car',
  225: 'car',
  226: 'car',
  227: 'car',
  240: 'car',
  245: 'car',
  246: 'car',
  247: 'car',
  248: 'car',
  258: 'car',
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

export function mapBiliCategory(tid, tname = '') {
  const numericTid = Number(tid)
  if (Number.isInteger(numericTid) && numericTid > 0 && TID_TO_CATEGORY[numericTid]) {
    return TID_TO_CATEGORY[numericTid]
  }
  const cleanName = String(tname || '').trim()
  if (cleanName) {
    for (const [pattern, category] of TNAME_RULES) {
      if (pattern.test(cleanName)) return category
    }
  }
  return 'other'
}
