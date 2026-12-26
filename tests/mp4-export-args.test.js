import test from 'node:test'
import assert from 'node:assert/strict'
import { buildOriginalMp4Args, hasActiveCrop } from '../src/amber/engine/mp4Args.js'

test('Bilibili DASH video-only MP4 export never uses stream copy and resets PTS cleanly', () => {
  const args = buildOriginalMp4Args({
    inputPath: 'input.mp4',
    outName: 'source_clip.mp4',
    ext: 'mp4',
    safeOffset: 2.35,
    safeDur: 5.0,
    crop: null,
    withAudio: false,
    multiThread: true,
  })

  assert.equal(args.includes('copy'), false, 'must never emit -c copy / -c:v copy')
  assert.deepEqual(args.slice(0, 6), ['-ss', '2.350', '-i', 'input.mp4', '-t', '5.000'])
  assert.ok(args.includes('-map') && args.includes('0:v:0'))
  assert.equal(args.includes('0:a:0?'), false)
  assert.ok(args.includes('-an'))

  const vfIdx = args.indexOf('-vf')
  assert.notEqual(vfIdx, -1)
  assert.equal(args[vfIdx + 1], 'setpts=PTS-STARTPTS,scale=trunc(iw/2)*2:trunc(ih/2)*2')

  assert.equal(args[args.indexOf('-c:v') + 1], 'libx264')
  assert.equal(args[args.indexOf('-preset') + 1], 'veryfast')
  assert.equal(args[args.indexOf('-crf') + 1], '18')
  assert.equal(args[args.indexOf('-pix_fmt') + 1], 'yuv420p')
  assert.equal(args[args.indexOf('-movflags') + 1], '+faststart')
})

test('Single-thread fallback selects ultrafast preset and local audio maps optional audio track', () => {
  const args = buildOriginalMp4Args({
    inputPath: '/work/input.mkv',
    outName: 'source_clip.mp4',
    ext: 'mkv',
    safeOffset: 12.5,
    safeDur: 4.2,
    crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.6 },
    withAudio: true,
    multiThread: false,
  })

  assert.equal(args.includes('copy'), false)
  assert.equal(args[args.indexOf('-preset') + 1], 'ultrafast')
  assert.ok(args.includes('0:a:0?'))
  assert.equal(args[args.indexOf('-c:a') + 1], 'aac')
  assert.equal(args[args.indexOf('-avoid_negative_ts') + 1], 'make_zero')
  assert.equal(args.includes('-an'), false)

  const vf = args[args.indexOf('-vf') + 1]
  assert.ok(vf.startsWith('crop=iw*0.5000:ih*0.6000:iw*0.1000:ih*0.2000,'))
  assert.equal(vf.includes('setpts=PTS-STARTPTS'), false, 'audio+video relies on synced -ss/-t')
  assert.ok(vf.endsWith('scale=trunc(iw/2)*2:trunc(ih/2)*2'))
})

test('GIF input trims inside filtergraph without input -ss/-t', () => {
  const args = buildOriginalMp4Args({
    inputPath: '/work/input.gif',
    ext: 'gif',
    safeOffset: 1.5,
    safeDur: 2.5,
    withAudio: false,
    multiThread: true,
  })

  assert.equal(args.includes('-ss'), false)
  assert.equal(args.includes('-t'), false)
  assert.deepEqual(args.slice(0, 2), ['-i', '/work/input.gif'])
  const vf = args[args.indexOf('-vf') + 1]
  assert.equal(
    vf,
    'trim=start=1.500:duration=2.500,setpts=PTS-STARTPTS,scale=trunc(iw/2)*2:trunc(ih/2)*2'
  )
})

test('hasActiveCrop ignores full-frame default crop and accepts real sub-crops', () => {
  assert.equal(hasActiveCrop(null), false)
  assert.equal(hasActiveCrop({ x: 0, y: 0, w: 1, h: 1 }), false)
  assert.equal(hasActiveCrop({ x: 0.05, y: 0, w: 0.9, h: 1 }), true)
})
