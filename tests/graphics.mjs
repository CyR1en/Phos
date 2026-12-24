// How much a page makes the browser hold, and how much two pages without any design take to show the same photos: one with
// every photo as wide as the window, and one with the very files the page itself has chosen, each about as large as it is there.
//
//   node tests/graphics.mjs http://127.0.0.1:8080/ [1440x900@2]
//
// CHROME names the browser. It runs unseen and without the keychain, with a profile of its own, and ends with this program.
//
// All numbers are what Chromium's renderer reports for the page, in MB: `tiles` is cc/tile_memory, what it has painted,
// `spare` is the part of it that it calls free, which it keeps some seconds to paint on again, and `images` is
// cc/image_memory, the photos it keeps decoded. That is not the graphics memory of the machine. The graphics
// process, the window and the driver need more, and how much of this lies on the graphics chip is up to them.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [url, size = '1440x900@2'] = process.argv.slice(2)
const [, width, height, density] = size.match(/^(\d+)x(\d+)@([\d.]+)$/) || []
if (!url || !width) { console.error('usage: node tests/graphics.mjs URL [WIDTHxHEIGHT@DENSITY]'); process.exit(2) }
const known = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome']
const chrome = process.env.CHROME || known.find(existsSync)
if (!chrome) { console.error('No Chromium found. Name one with CHROME=/path/to/it.'); process.exit(2) }
const wait = ms => new Promise(done => setTimeout(done, ms))

const running = new Set()
process.on('exit', () => { for (const end of running) end() })
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1))

async function start() {
  const profile = mkdtempSync(join(tmpdir(), 'phos-graphics-'))
  // Through a pipe and not a port: when this program goes, however it goes, the pipe closes and the browser ends.
  const browser = spawn(chrome, ['--headless=new', '--enable-gpu', '--remote-debugging-pipe', '--no-first-run', '--use-mock-keychain', '--password-store=basic', '--hide-scrollbars', `--user-data-dir=${profile}`,
    '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-breakpad', `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE ${new URL(url).hostname}`,
    `--window-size=${width},${height}`, `--force-device-scale-factor=${density}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], detached: true })
  const gone = new Promise(done => browser.on('exit', done))
  const end = () => {
    running.delete(end)
    try { process.kill(-browser.pid, 'SIGKILL') } catch {}
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
  running.add(end)
  let said = '', last = 0, part = ''
  const open = new Map(), heard = new Set(), [, , complaints, to, from] = browser.stdio
  complaints.on('data', text => { said = (said + text).slice(-800) })
  gone.then(code => { for (const { fail } of open.values()) fail(new Error(`the browser ended with ${code}\n${said}`)) })
  to.on('error', () => {})
  from.setEncoding('utf8').on('data', text => {
    const all = (part + text).split('\0')
    part = all.pop()
    for (const one of all) {
      const m = JSON.parse(one)
      if (m.id) { const { done, fail } = open.get(m.id); open.delete(m.id); m.error ? fail(new Error(m.error.message)) : done(m.result) }
      else for (const f of heard) f(m)
    }
  })
  const send = (method, params = {}, sessionId) => new Promise((done, fail) => { open.set(++last, { done, fail }); to.write(JSON.stringify({ id: last, method, params, sessionId }) + '\0') })
  // The pipe is there before the page is.
  let tab
  while (!(tab = (await send('Target.getTargets')).targetInfos.find(t => t.type === 'page'))) await wait(50)
  const { sessionId } = await send('Target.attachToTarget', { targetId: tab.targetId, flatten: true })
  const run = async (code, awaitPromise = true) => (await send('Runtime.evaluate', { expression: code, awaitPromise, returnByValue: true }, sessionId)).result.value

  /** Asks every process what it holds and adds up what web pages do. Chromium's own window is a page too, under another name. */
  async function count(when) {
    const held = new Map(), pages = new Set()
    const listen = m => {
      if (m.method !== 'Tracing.dataCollected') return
      for (const e of m.params.value) {
        if (e.name === 'process_name' && e.args.name === 'Renderer') pages.add(e.pid)
        for (const [name, v] of Object.entries(e.args?.dumps?.allocators || {})) {
          if (!held.has(e.pid)) held.set(e.pid, {})
          const own = held.get(e.pid), mb = what => parseInt(v.attrs?.[what]?.value || '0', 16) / 1048576
          own[name] = mb('size')
          if (name.startsWith('cc/tile_memory/')) own.spare = (own.spare || 0) + mb('free_size')
        }
      }
    }
    heard.add(listen)
    await send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['disabled-by-default-memory-infra'], excludedCategories: ['*'] } })
    await send('Tracing.requestMemoryDump', { levelOfDetail: 'detailed' })
    const complete = new Promise(done => heard.add(function f(m) { if (m.method === 'Tracing.tracingComplete') { heard.delete(f); done() } }))
    await send('Tracing.end')
    await complete
    heard.delete(listen)
    const sum = name => [...pages].reduce((all, pid) => all + (held.get(pid)?.[name] || 0), 0)
    const tiles = sum('cc/tile_memory'), images = sum('cc/image_memory')
    if (!tiles) throw new Error('the browser does not say what the page holds')
    return { when, tiles: Math.round(tiles), spare: Math.round(sum('spare')), images: Math.round(images), together: Math.round(tiles + images) }
  }
  const stop = async () => { send('Browser.close').catch(() => {}); await Promise.race([gone, wait(3000)]); end() }
  return { send, run, count, stop, sessionId }
}

/** What a page without any design is made of: photos one below the other. */
const PLAIN = `const plain = all => {
  document.querySelectorAll('link[rel=stylesheet], style').forEach(n => n.remove())
  document.body.innerHTML = all.map(one => '<p style="margin:0 0 200px"><img ' + one + '></p>').join('')
}`
const WIDE = `{ ${PLAIN}
  const all = new Map([...document.querySelectorAll('img[srcset]')].map(i => [i.srcset, i.width / i.height || 1.5]))
  plain([...all].map(([set, r]) => 'srcset="' + set + '" sizes="100vw" style="display:block;width:100%;aspect-ratio:' + r + '"'))
}`
const same = files => `{ ${PLAIN}
  plain(${JSON.stringify(files)}.map(f => 'src="' + f.src + '" style="display:block;object-fit:cover;width:' + f.w + 'px;height:' + f.h + 'px"'))
}`
/** The files a page has loaded, each once, with the largest size it has on the page. A photo may reach past the window: that part is never painted. */
const FILES = `(() => {
  const all = new Map()
  for (const i of document.images) {
    if (!i.currentSrc.startsWith('http') || !i.naturalWidth) continue
    const w = Math.min(innerWidth, i.offsetWidth || 320), h = Math.min(innerHeight, i.offsetHeight || 240)
    if (!(all.get(i.currentSrc)?.w >= w)) all.set(i.currentSrc, { src: i.currentSrc, w, h })
  }
  return [...all.values()]
})()`

/** Opens the page, turns it into a plain one if `plain` says how, and goes through it. `seen` gets the files that were loaded on the way. */
async function measure(title, plain, seen = () => {}) {
  const b = await start()
  try {
    await b.send('Page.enable', {}, b.sessionId)
    await b.send('Page.navigate', { url }, b.sessionId)
    await wait(2500)
    if (plain) await b.run(plain)
    const [real, tall] = await b.run('[devicePixelRatio, Math.round(document.documentElement.scrollHeight / innerHeight)]')
    await b.run(`new Promise(done => {
      let first
      const far = document.documentElement.scrollHeight - innerHeight
      requestAnimationFrame(function step(t) { first ??= t; const part = Math.min(1, (t - first) / 10000); scrollTo({ top: far * part, behavior: 'instant' }); part < 1 ? requestAnimationFrame(step) : done() })
    })`)
    await wait(300)
    const out = [await b.count('after ten seconds of scrolling')]
    const files = await b.run(FILES)
    seen(files)
    // Nobody touches the page now. After some seconds the browser gives back what it no longer needs.
    await wait(10000)
    out.push(await b.count('ten seconds later, at rest'))
    await b.run(`scrollTo({ top: 0, behavior: 'instant' })`)
    await wait(10000)
    out.push(await b.count('back at the top, ten seconds later'))
    return { title: `${title}, ${tall} screens long, ${files.length} image files, ${real} pixels to the point`, out }
  } finally { await b.stop() }
}

let chosen
const files = new Promise(done => { chosen = done })
const page = measure('The page', '', chosen)
const results = await Promise.all([
  page,
  Promise.race([files, page]).then(() => files).then(f => measure('The same image files at about the same sizes on a plain page', same(f))),
  measure('The same photos across the whole window on a plain page', WIDE),
])
for (const { title, out } of results) {
  console.log('\n' + title)
  for (const { when, tiles, spare, images, together } of out) console.log(`  ${when.padEnd(36)}${String(together).padStart(5)} MB  (${tiles} tiles, ${spare} of them spare, ${images} images)`)
}
