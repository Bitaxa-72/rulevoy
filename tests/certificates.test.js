import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

test('certificates follow about and match the desktop and mobile frames without page overflow', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-certificates-test-'))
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
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false })
      await send('Page.navigate', { url: server.resolvedUrls.local[0] })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const result = await evaluate(`(() => {
          const section = document.querySelector('.certificates')
          if (!section || document.fonts.status !== 'loaded') return null
          section.scrollIntoView()
          const images = [...section.querySelectorAll('.certificates__card:not([data-carousel-clone]) .certificates__image')]
          if (images.length !== 6 || images.some((image) => !image.complete || !image.naturalWidth)) return null
          const outer = section.getBoundingClientRect()
          const rect = (selector) => { const r = section.querySelector(selector).getBoundingClientRect(); return { x: r.x - outer.x, y: r.y - outer.y, width: r.width, height: r.height } }
          const track = section.querySelector('.certificates__track')
          return { x: outer.x, y: outer.y + scrollY, width: outer.width, height: outer.height, aboutBottom: document.querySelector('.about').getBoundingClientRect().bottom + scrollY, pageWidth: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth, screenWidth: innerWidth, cards: images.length, heading: rect('.certificates__heading'), track: rect('.certificates__track'), first: rect('.certificates__card'), visual: rect('.certificates__visual'), caption: rect('.certificates__caption'), second: rect('.certificates__card:nth-child(2)'), scrollWidth: track.scrollWidth, clientWidth: track.clientWidth }
        })()`)
        if (result) return result
        await pause(50)
      }
      assert.fail(`Certificates did not load at ${width}px`)
    }
    const layouts = []
    for (const width of [1920, 1440, 768, 577, 576, 402, 320]) layouts.push(await inspect(width))
    for (const layout of layouts) {
      assert.ok(layout.pageWidth <= layout.viewport, `${layout.viewport}px page overflow: ${JSON.stringify(layout)}`)
      assert.equal(layout.cards, 6)
    }
    const desktop = layouts[0]
    assert.ok(Math.abs(desktop.y - 3182) < 1)
    assert.ok(Math.abs(desktop.y - desktop.aboutBottom - 120) < 1)
    assert.ok(Math.abs(desktop.width - desktop.viewport) < 1 && Math.abs(desktop.height - 713) < 1, JSON.stringify(desktop))
    assert.ok(Math.abs(desktop.heading.x - (desktop.width - 1660) / 2) < 1 && Math.abs(desktop.heading.y - 80) < 1)
    assert.ok(Math.abs(desktop.first.x - (desktop.width - 1660) / 2) < 1 && Math.abs(desktop.first.y - 167) < 1)
    assert.ok(Math.abs(desktop.visual.width - 260) < 1 && Math.abs(desktop.visual.height - 356) < 1)
    assert.ok(Math.abs(desktop.second.x - desktop.first.x - 280) < 1 && Math.abs(desktop.caption.y - 543) < 1)
    const mobile = layouts.find((layout) => layout.screenWidth === 402)
    assert.ok(Math.abs(mobile.y - mobile.aboutBottom - 60) < 1, JSON.stringify(mobile))
    assert.ok(Math.abs(mobile.width - mobile.viewport) < 1 && Math.abs(mobile.height - 589) < 1)
    assert.ok(Math.abs(mobile.heading.x - 20) < 1 && Math.abs(mobile.heading.y - 50) < 1)
    assert.ok(Math.abs(mobile.first.x - 20) < 1 && Math.abs(mobile.first.y - 115) < 1)
    assert.ok(Math.abs(mobile.second.x - 302) < 1 && Math.abs(mobile.caption.y - 487) < 1)
    assert.ok(mobile.scrollWidth > mobile.clientWidth)
    await inspect(1920)
    const index = () => evaluate("document.querySelector('.certificates__viewport').swiper.realIndex")
    const firstIndex = await index()
    await evaluate("document.querySelector('.certificates__next').click()")
    await pause(450)
    assert.notEqual(await index(), firstIndex)
    await evaluate("document.querySelector('.certificates__previous').click()")
    await pause(450)
    assert.equal(await index(), firstIndex)
    await inspect(1440)
    const overflowIndex = await index()
    await evaluate("document.querySelector('.certificates__next').click()")
    await pause(450)
    assert.notEqual(await index(), overflowIndex)
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
