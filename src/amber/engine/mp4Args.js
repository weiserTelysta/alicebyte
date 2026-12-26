// Pure FFmpeg argument builder for frame-accurate, original-resolution MP4 export.
// Intentionally avoids `-c copy` stream copy, which snaps to preceding GOP keyframes
// (often 3-10s early on Bilibili DASH or local videos) and bleeds trailing B-frames.

export function hasActiveCrop(crop) {
  return Boolean(
    crop &&
    crop.w > 0.05 &&
    crop.h > 0.05 &&
    (crop.x > 0.005 || crop.y > 0.005 || crop.w < 0.995 || crop.h < 0.995)
  )
}

export function buildOriginalMp4Args({
  inputPath,
  outName = 'source_clip.mp4',
  ext = 'mp4',
  safeOffset = 0,
  safeDur = 5,
  crop = null,
  withAudio = false,
  multiThread = true,
}) {
  const isGif = ext === 'gif'
  const offset = Math.max(0, Number(safeOffset) || 0)
  const duration = Math.max(0.1, Number(safeDur) || 5)
  const filters = []

  if (isGif) {
    filters.push(`trim=start=${offset.toFixed(3)}:duration=${duration.toFixed(3)}`, 'setpts=PTS-STARTPTS')
  }

  if (hasActiveCrop(crop)) {
    const cw = Math.max(0.05, Math.min(1, crop.w)).toFixed(4)
    const ch = Math.max(0.05, Math.min(1, crop.h)).toFixed(4)
    const cx = Math.max(0, Math.min(1 - Number(cw), crop.x)).toFixed(4)
    const cy = Math.max(0, Math.min(1 - Number(ch), crop.y)).toFixed(4)
    filters.push(`crop=iw*${cw}:ih*${ch}:iw*${cx}:ih*${cy}`)
  }

  // On video-only outputs (Bilibili DASH & -an fallback), reset PTS cleanly to 0.000
  // so no player sees an edit-list pre-roll offset.
  if (!isGif && !withAudio) {
    filters.push('setpts=PTS-STARTPTS')
  }

  // H.264 yuv420p requires even dimensions without scaling down original resolution.
  filters.push('scale=trunc(iw/2)*2:trunc(ih/2)*2')

  return [
    ...(isGif
      ? ['-i', inputPath]
      : ['-ss', offset.toFixed(3), '-i', inputPath, '-t', duration.toFixed(3)]),
    '-map',
    '0:v:0',
    ...(withAudio ? ['-map', '0:a:0?'] : []),
    '-vf',
    filters.join(','),
    '-c:v',
    'libx264',
    '-preset',
    multiThread ? 'veryfast' : 'ultrafast',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    ...(withAudio ? ['-c:a', 'aac', '-b:a', '128k', '-avoid_negative_ts', 'make_zero'] : ['-an']),
    '-movflags',
    '+faststart',
    '-y',
    outName,
  ]
}
