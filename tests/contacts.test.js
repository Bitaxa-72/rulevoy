import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const source = (path) => readFile(new URL(path, `file:///${root.replaceAll('\\', '/')}/`), 'utf8')
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

test('contacts component follows customer reviews and includes the Figma details', async () => {
  const [page, entry, styles, contacts] = await Promise.all([
    source('index.html'),
    source('assets/main.js'),
    source('assets/main.css'),
    source('assets/components/contacts/contacts.html')
  ])

  assert.match(page, /data-component="customer-reviews"[\s\S]*data-component="contacts"/)
  assert.match(entry, /contactsTemplate/)
  assert.match(styles, /components\/contacts\/contacts\.css/)
  assert.match(contacts, /НАШ АВТОСЕРВИС НА КАРТЕ/)
  assert.match(contacts, /426060, г\. Ижевск, ул\. Автозаводская, 5а/)
  assert.match(contacts, /tel:\+73412770949/)
  assert.match(contacts, /Ежедневно 08:00 — 20:00 без обеда/)
  assert.match(contacts, /ПОСТРОИТЬ МАРШРУТ<\/span><span>В ЯНДЕКС КАРТАХ/)
  assert.match(contacts, /ПОСТРОИТЬ МАРШРУТ<\/span><span>В GOOGLE MAPS/)
  assert.match(contacts, /contacts__map/)
})

test('contacts match the desktop and mobile geometry without horizontal overflow', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-contacts-test-'))
  const server = await createServer({ root, server: { host: '127.0.0.1', port: 0 } })
  let chrome
  let socket
  try {
    await server.listen()
    chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore' })
    let port
    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0])
        break
      } catch {
        await pause(50)
      }
    }
    assert.ok(port)
    const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
    socket = new WebSocket(tabs.find((tab) => tab.type === 'page').webSocketDebuggerUrl)
    await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }))
    let nextId = 0
    const pending = new Map()
    socket.addEventListener('message', (event) => {
      const response = JSON.parse(event.data)
      const resolve = pending.get(response.id)
      if (resolve) {
        pending.delete(response.id)
        resolve(response)
      }
    })
    const send = (method, params = {}) => new Promise((resolve) => {
      const id = ++nextId
      pending.set(id, resolve)
      socket.send(JSON.stringify({ id, method, params }))
    })
    const evaluate = async (expression) => {
      const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      return response.result?.result?.value
    }
    const inspect = async (width) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1100, deviceScaleFactor: 1, mobile: false })
      await send('Page.navigate', { url: server.resolvedUrls.local[0] })
      let result
      for (let attempt = 0; attempt < 100; attempt += 1) {
        result = await evaluate(`(() => {
          const section = document.querySelector('.contacts')
          if (!section || document.fonts.status !== 'loaded') return null
          if ([...section.querySelectorAll('img')].some((image) => !image.complete || !image.naturalWidth)) return null
          const outer = section.getBoundingClientRect()
          const rect = (selector) => { const r = section.querySelector(selector).getBoundingClientRect(); return { x: r.x - outer.x, y: r.y - outer.y, width: r.width, height: r.height } }
          const frame = section.querySelector('.contacts__map-frame')
          return { width: outer.width, height: outer.height, fullWidth: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth, heading: rect('.contacts__heading'), card: rect('.contacts__card'), map: rect('.contacts__map'), frame: frame ? rect('.contacts__map-frame') : null, frameSrc: frame?.src, frameTitle: frame?.title, frameBorder: frame ? getComputedStyle(frame).borderTopWidth : null, address: rect('.contacts__address'), phone: rect('.contacts__phone'), hours: rect('.contacts__hours'), yandex: rect('.contacts__route--yandex'), google: rect('.contacts__route--google'), pin: rect('.contacts__pin'), links: [...section.querySelectorAll('a')].map((a) => a.href) }
        })()`)
        if (result) break
        await pause(50)
      }
      assert.ok(result, `Contacts did not load at ${width}px`)
      if (process.env.CONTACTS_SCREENSHOT && [1920, 402].includes(width)) {
        await evaluate("document.querySelector('.contacts').scrollIntoView()")
        await pause(8000)
        const capture = await send('Page.captureScreenshot', { format: 'png' })
        await writeFile(join(tmpdir(), `rulevoy-contacts-${width}.png`), Buffer.from(capture.result.data, 'base64'))
      }
      return result
    }
    const layouts = new Map()
    for (const width of [1920, 1440, 1100, 900, 577, 576, 402, 320]) layouts.set(width, await inspect(width))
    for (const [width, layout] of layouts) {
      assert.ok(layout.fullWidth <= layout.viewport, `${width}: horizontal overflow: ${layout.fullWidth} > ${layout.viewport}`)
      assert.ok(layout.map.x + layout.map.width <= width, `${width}: ${JSON.stringify(layout)}`)
      assert.deepEqual(layout.frame, layout.map, `${width}: embedded map does not fill the card`)
      assert.equal(layout.frameBorder, '0px')
      assert.match(layout.frameSrc, /^https:\/\/yandex\.ru\/map-widget\/v1\/\?.*\boid=1167851040(?:&|$)/)
      assert.match(layout.frameTitle, /Рулевой/)
      assert.ok(layout.address.y + layout.address.height <= layout.phone.y, `${width}: address overlaps phone`)
      assert.ok(layout.hours.y + layout.hours.height <= layout.yandex.y, `${width}: hours overlap route`)
      assert.ok(layout.yandex.y + layout.yandex.height <= layout.google.y, `${width}: route buttons overlap`)
      assert.ok(layout.links.some((link) => link.startsWith('tel:+73412770949')))
      assert.ok(layout.links.some((link) => link.startsWith('https://yandex.ru/maps/')))
      assert.ok(layout.links.some((link) => link.startsWith('https://www.google.com/maps/dir/')))
    }
    const desktop = layouts.get(1920)
    assert.equal(desktop.height, 804)
    assert.deepEqual(desktop.heading, { x: 130, y: 80, width: 1660, height: 47 })
    assert.deepEqual(desktop.card, { x: 130, y: 167, width: 540, height: 466 })
    assert.deepEqual(desktop.map, { x: 690, y: 167, width: 1100, height: 466 })
    const mobile = layouts.get(402)
    assert.equal(mobile.height, 973)
    assert.equal(mobile.heading.x, 20)
    assert.equal(mobile.heading.y, 50)
    assert.equal(mobile.heading.height, 78)
    assert.deepEqual(mobile.card, { x: 20, y: 154, width: 361, height: 477 })
    assert.deepEqual(mobile.map, { x: 20, y: 651, width: 361, height: 252 })
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
