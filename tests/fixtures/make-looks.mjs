// Makes `looks.json`: for the sample photos and two drawings, what 1.x and Phos keep of each as a small picture. The tests
// of the import compare them. Needs `sharp`, which 1.x used, and `sips`, which is part of macOS:
//
//   npm install sharp && node make-looks.mjs <photos folder> <phos binary> looks.json
import sharp from 'sharp'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [photos, phos, out] = process.argv.slice(2)
const work = mkdtempSync(join(tmpdir(), 'looks-'))
mkdirSync(join(work, 'photos/a'), { recursive: true })

/** The `blur` of 1.9.0, see its `scripts/generate-content.mjs`. */
async function tiny(file) {
  const { data, info } = await sharp(file).rotate().resize(2560, 2560, { fit: 'inside', withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true })
  const small = await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } }).resize(20, null, { fit: 'inside' }).webp({ quality: 30 }).toBuffer()
  return `data:image/webp;base64,${small.toString('base64')}`
}

const draw = shape => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#182032"/>${shape}</svg>`))
const all = readdirSync(photos, { recursive: true }).filter(f => f.endsWith('.jpg')).sort().map(f => [f.replace('.jpg', ''), sharp(join(photos, f)).rotate().resize(1200)])
all.push(['circle', draw('<circle cx="300" cy="200" r="33" fill="#f4adae"/>')], ['square', draw('<rect x="370" y="175" width="60" height="60" fill="#6dc8bf"/>')])

const looks = []
for (const [name, picture] of all) {
  const tiff = join(work, 'a.tiff'), copy = join(work, 'photos/a/a.jpg')
  const { width, height } = await picture.tiff().toFile(tiff)
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '60', tiff, '--out', copy], { stdio: 'ignore' })
  const developed = JSON.parse(execFileSync(phos, ['develop', join(work, 'photos'), join(work, 'cache')], { input: '{"id":"a/a.jpg"}' }))
  // Of the TIFF by 1.x, of a JPEG that was saved from it by 1.x, and of that one by Phos.
  looks.push({ name, ratio: width / height, old: await tiny(tiff), copy: await tiny(copy), now: developed.blur })
}
writeFileSync(out, `[\n${looks.map(one => JSON.stringify(one)).join(',\n')}\n]\n`)
rmSync(work, { recursive: true })
