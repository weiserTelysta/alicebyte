// Copy lightweight same-origin ffmpeg.wasm JS loaders into public/vendor/ffmpeg/
// and stage the >25 MiB .wasm binaries into .work/r2-vendor/vendor/ffmpeg/ for R2 CDN upload.
import { copyFile, mkdir } from 'node:fs/promises'

const pubBase = 'public/vendor/ffmpeg'
const r2Base = '.work/r2-vendor/vendor/ffmpeg'

await mkdir(pubBase + '/mt', { recursive: true })
await mkdir(pubBase + '/st', { recursive: true })
await mkdir(r2Base + '/mt', { recursive: true })
await mkdir(r2Base + '/st', { recursive: true })

for (const file of ['worker.js', 'const.js', 'utils.js', 'errors.js']) {
  await copyFile(`node_modules/@ffmpeg/ffmpeg/dist/esm/${file}`, `${pubBase}/${file}`)
}

await copyFile('node_modules/@ffmpeg/core-mt/dist/esm/ffmpeg-core.js', `${pubBase}/mt/ffmpeg-core.js`)
await copyFile('node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.js', `${pubBase}/st/ffmpeg-core.js`)

await copyFile('node_modules/@ffmpeg/core-mt/dist/esm/ffmpeg-core.wasm', `${r2Base}/mt/ffmpeg-core.wasm`)
await copyFile('node_modules/@ffmpeg/core/dist/esm/ffmpeg-core.wasm', `${r2Base}/st/ffmpeg-core.wasm`)

console.log('Prepared same-origin JS loaders in public/vendor/ffmpeg and staged .wasm in .work/r2-vendor')
