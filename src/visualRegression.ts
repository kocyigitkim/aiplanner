import { createHash } from 'node:crypto'
import { Store, key } from './store'
import { setting, set } from './studio'
import { crc32, inflateSync } from 'node:zlib'

// The capture tool produces non-interlaced 8-bit RGB/RGBA screenshots.
export function decodeCapture(png: Buffer, width: number) {
  if (
    png.length < 57 ||
    png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    png.readUInt32BE(8) !== 13 ||
    png.toString('ascii', 12, 16) !== 'IHDR' ||
    png.readUInt32BE(16) !== width
  )
    return undefined
  const height = png.readUInt32BE(20),
    channels = png[25] === 6 ? 4 : 3
  if (
    !height ||
    height > 8192 ||
    png[24] !== 8 ||
    ![2, 6].includes(png[25]) ||
    png[26] ||
    png[27] ||
    png[28]
  )
    return undefined
  const blocks: Buffer[] = []
  for (let at = 8; at + 12 <= png.length;) {
    const end = at + 8 + png.readUInt32BE(at),
      tag = png.toString('ascii', at + 4, at + 8)
    if (end + 4 > png.length || crc32(png.subarray(at + 4, end)) !== png.readUInt32BE(end))
      return undefined
    if (
      (at === 8 && tag !== 'IHDR') ||
      (at > 8 && tag === 'IHDR') ||
      tag === 'tRNS' ||
      tag === 'acTL'
    )
      return undefined
    if (tag === 'IDAT') blocks.push(png.subarray(at + 8, end))
    if (tag === 'IEND') {
      if (end + 4 !== png.length || end !== at + 8 || !blocks.length) return undefined
      const stride = 1 + width * channels
      try {
        const bytes = inflateSync(Buffer.concat(blocks), { maxOutputLength: height * stride })
        if (bytes.length !== height * stride) return undefined
        for (let row = 0; row < height; row++) if (bytes[row * stride] > 4) return undefined
        return pixels(bytes, width, height, channels)
      } catch {
        return undefined
      }
    }
    at = end + 4
  }
  return undefined
}

function paeth(a: number, b: number, c: number) {
  const p = a + b - c,
    da = Math.abs(p - a),
    db = Math.abs(p - b),
    dc = Math.abs(p - c)
  return da <= db && da <= dc ? a : db <= dc ? b : c
}

// Undo each PNG filter. Use the same RGBA format for RGB and RGBA captures.
function pixels(bytes: Buffer, width: number, height: number, channels: number) {
  const digest = createHash('sha256')
  const row = Buffer.alloc(width * 4)
  let previous = Buffer.alloc(width * channels),
    current = Buffer.alloc(width * channels)
  let at = 0
  for (let y = 0; y < height; y++) {
    const filter = bytes[at++]
    for (let x = 0; x < current.length; x++) {
      const left = x >= channels ? current[x - channels] : 0,
        top = previous[x],
        corner = x >= channels ? previous[x - channels] : 0
      const prediction =
        filter === 0
          ? 0
          : filter === 1
            ? left
            : filter === 2
              ? top
              : filter === 3
                ? (left + top) >> 1
                : paeth(left, top, corner)
      current[x] = bytes[at++] + prediction
    }
    if (channels === 4) digest.update(current)
    else {
      for (let x = 0; x < width; x++) {
        row[x * 4] = current[x * 3]
        row[x * 4 + 1] = current[x * 3 + 1]
        row[x * 4 + 2] = current[x * 3 + 2]
        row[x * 4 + 3] = 255
      }
      digest.update(row)
    }
    ;[previous, current] = [current, previous]
  }
  return { height, digest: digest.digest('hex') }
}

export type ImageSample = { theme: string; width: number; height: number; digest: string }
export function compareScreens(s: Store, project: string, screen: string, samples: ImageSample[]) {
  const name = 'baseline:' + key(screen)
  const before = setting(s, project, name)
  const prior: ImageSample[] = JSON.parse(before || '[]')
  const changes = samples.map((sample) => {
    const old = prior.find((row) => row.theme === sample.theme && row.width === sample.width)
    const result = !old
      ? 'No reference'
      : old.height === sample.height && old.digest === sample.digest
        ? 'Equal'
        : 'Changed'
    return { theme: sample.theme, width: sample.width, result }
  })
  return { name, before, changes, after: JSON.stringify(samples) }
}
export function saveBaseline(
  s: Store,
  project: string,
  comparison: ReturnType<typeof compareScreens>,
) {
  if (setting(s, project, comparison.name) !== comparison.before)
    throw Error('The reference changed. Review the images again.')
  set(s, project, comparison.name, comparison.after)
}
