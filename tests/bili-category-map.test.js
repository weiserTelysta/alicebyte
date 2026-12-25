import assert from 'node:assert/strict'
import { mapBiliCategory, resolveBiliCategory } from '../src/amber/engine/biliCategoryMap.js'

assert.equal(mapBiliCategory(17, '单机游戏'), 'game')
assert.equal(mapBiliCategory(171, '电子竞技'), 'game')
assert.equal(mapBiliCategory(33, '连载动画'), 'anime')
assert.equal(mapBiliCategory(24, 'MAD·AMV'), 'douga')
assert.equal(mapBiliCategory(22, '鬼畜调教'), 'kichiku')
assert.equal(mapBiliCategory(20, '宅舞'), 'dance')
assert.equal(mapBiliCategory(182, '影视杂谈'), 'film')
assert.equal(mapBiliCategory(31, '翻唱'), 'music')
assert.equal(mapBiliCategory(95, '数码'), 'tech')
assert.equal(mapBiliCategory(201, '科学科普'), 'knowledge')
assert.equal(mapBiliCategory(76, '美食制作'), 'food')
assert.equal(mapBiliCategory(218, '喵星人'), 'pet')
assert.equal(mapBiliCategory(235, '篮球'), 'sports')
assert.equal(mapBiliCategory(138, '搞笑'), 'life')
assert.equal(mapBiliCategory(157, '美妆护肤'), 'fashion')
assert.equal(mapBiliCategory(245, '赛车'), 'car')

// Real Bilibili responses now return empty tname/tname_v2 alongside numeric tid / tid_v2
assert.deepEqual(resolveBiliCategory({ tid: 65, tname: '', tidV2: 2073, tnameV2: '' }), {
  category: 'game',
  label: '网络游戏',
  detected: true,
})
assert.deepEqual(resolveBiliCategory({ tid: 193, tname: '', tidV2: 2017, tnameV2: '' }), {
  category: 'music',
  label: 'MV',
  detected: true,
})
assert.deepEqual(resolveBiliCategory({ tid: 0, tname: '', tidV2: 2073, tnameV2: '' }), {
  category: 'game',
  label: '动作竞技游戏',
  detected: true,
})

// Fallback by tname when tid is unknown/new
assert.equal(mapBiliCategory(99999, '格斗电子竞技'), 'game')
assert.equal(mapBiliCategory(0, '国创原创动画'), 'anime')
assert.equal(mapBiliCategory(0, '神秘未知分区'), 'other')
assert.equal(mapBiliCategory(undefined, ''), 'other')
assert.deepEqual(resolveBiliCategory({ tid: 0, tname: '' }), {
  category: 'other',
  label: '',
  detected: false,
})

console.log('biliCategoryMap tests passed.')
