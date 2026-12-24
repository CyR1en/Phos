// How much graphics memory a page takes, and how much a page without any design takes to show the same photos.
//
//   node tests/graphics.mjs http://127.0.0.1:8080/ [1440x900@2]
//
// CHROME names the browser. It runs unseen, with a profile of its own. All numbers are what Chromium counts for
// the page, in MB: `painted` is cc/tile_memory, `photos` is cc/image_memory, the photos it keeps decoded.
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

async function start() {
  const profile = mkdtempSync(join(tmpdir(), 'phos-graphics-'))
  const browser = spawn(chrome, ['--headless=new', '--enable-gpu', '--remote-debugging-port=0', '--no-first-run', '--use-mock-keychain', '--password-store=basic', '--hide-scrollbars', `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`, `--force-device-scale-factor=${density}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  const address = await new Promise((done, fail) => {
    let said = ''
    browser.stderr.on('data', part => { said += part; const m = said.match(/ws:\/\/\S+/); if (m) done(m[0]) })
    browser.on('exit', code => fail(new Error(`the browser ended with ${code}\n${said.slice(-800)}`)))
  })
  const socket = new WebSocket(address)
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail })
  let last = 0
  const open = new Map(), heard = new Set()
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data)
    if (m.id) { const { done, fail } = open.get(m.id); open.delete(m.id); m.error ? fail(new Error(m.error.message)) : done(m.result) }
    else for (const f of heard) f(m)
  }
  const send = (method, params = {}, sessionId) => new Promise((done, fail) => { open.set(++last, { done, fail }); socket.send(JSON.stringify({ id: last, method, params, sessionId })) })
  const { targetInfos } = await send('Target.getTargets')
  const { sessionId } = await send('Target.attachToTarget', { targetId: targetInfos.find(t => t.type === 'page').targetId, flatten: true })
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
          held.get(e.pid)[name] = parseInt(v.attrs?.size?.value || '0', 16) / 1048576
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
    const painted = sum('cc/tile_memory'), photos = sum('cc/image_memory')
    if (!painted) throw new Error('the browser does not say what the page holds')
    return { when, painted: Math.round(painted), photos: Math.round(photos), together: Math.round(painted + photos) }
  }
  /** Lets the browser give back what it no longer needs. It does that some seconds later, and only while it draws. */
  const rest = () => run(`new Promise(done => { let n = 0; const timer = setInterval(() => { scrollBy(0, n++ % 2 ? -1 : 1); if (n > 30) { clearInterval(timer); done() } }, 300) })`)
  const stop = async () => { await send('Browser.close').catch(() => {}); await wait(500); browser.kill(); rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }
  return { send, run, count, rest, stop, sessionId }
}

async function measure(plain) {
  const b = await start()
  try {
    await b.send('Page.enable', {}, b.sessionId)
    await b.send('Page.navigate', { url }, b.sessionId)
    await wait(2500)
    if (plain) {
      await b.run(`{
        const all = new Map([...document.querySelectorAll('img[srcset]')].map(i => [i.srcset, i.width / i.height || 1.5]))
        document.querySelectorAll('link[rel=stylesheet], style').forEach(n => n.remove())
        document.body.innerHTML = [...all].map(([set, r]) => '<p style="margin:0 0 200px"><img srcset="' + set + '" sizes="100vw" style="display:block;width:100%;aspect-ratio:' + r + '"></p>').join('')
      }`)
    }
    const [real, tall] = await b.run('[devicePixelRatio, Math.round(document.documentElement.scrollHeight / innerHeight)]')
    await b.run(`new Promise(done => {
      let first
      const far = document.documentElement.scrollHeight - innerHeight
      requestAnimationFrame(function step(t) { first ??= t; const part = Math.min(1, (t - first) / 10000); scrollTo({ top: far * part, behavior: 'instant' }); part < 1 ? requestAnimationFrame(step) : done() })
    })`)
    await wait(300)
    const out = [await b.count('after ten seconds of scrolling')]
    await b.rest()
    out.push(await b.count('at the end, nine seconds later'))
    await b.run(`scrollTo({ top: 0, behavior: 'instant' })`)
    await b.rest()
    out.push(await b.count('back at the top, at rest'))
    return { title: `${plain ? 'The same photos on a plain page' : 'The page'}, ${tall} screens long, ${real} pixels to the point`, out }
  } finally { await b.stop() }
}

for (const { title, out } of await Promise.all([measure(false), measure(true)])) {
  console.log('\n' + title)
  for (const { when, painted, photos, together } of out) console.log(`  ${when.padEnd(32)}${String(together).padStart(5)} MB  (${painted} painted, ${photos} photos)`)
}
