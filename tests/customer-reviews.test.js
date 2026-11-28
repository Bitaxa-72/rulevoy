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

test('customer reviews follow video reviews and cycle through the Figma cards', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-customer-reviews-test-'))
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
          const section = document.querySelector('.customer-reviews')
          if (!section || document.fonts.status !== 'loaded') return null
          const images = [...section.querySelectorAll('img')]
          if (images.some((image) => !image.complete || !image.naturalWidth)) return null
          const outer = section.getBoundingClientRect()
          const rect = (selector) => { const r = section.querySelector(selector).getBoundingClientRect(); return { x: r.x - outer.x, y: r.y - outer.y, width: r.width, height: r.height } }
          const viewport = section.querySelector('.customer-reviews__viewport').getBoundingClientRect()
          return { x: outer.x, right: outer.right, y: outer.y + scrollY, width: outer.width, height: outer.height, clientWidth: document.documentElement.clientWidth, videoBottom: document.querySelector('.video-reviews').getBoundingClientRect().bottom + scrollY, cards: section.querySelectorAll('.customer-reviews__card:not([data-carousel-clone])').length, visibleCards: [...section.querySelectorAll('.customer-reviews__card')].filter((card) => { const bounds = card.getBoundingClientRect(); return bounds.left < viewport.right - 1 && bounds.right > viewport.left + 1 }).length, authors: [...section.querySelectorAll('.customer-reviews__card:not([data-carousel-clone]) .customer-reviews__author')].map((node) => node.textContent.trim()), heading: rect('.customer-reviews__heading'), first: rect('.customer-reviews__card'), second: rect('.customer-reviews__card:nth-child(2)'), fourth: rect('.customer-reviews__card:nth-child(4)'), avatar: rect('.customer-reviews__avatar'), rating: rect('.customer-reviews__rating'), previous: rect('.customer-reviews__previous'), next: rect('.customer-reviews__next') }
        })()`)
        if (result) return result
        await pause(50)
      }
      assert.fail(`Customer reviews did not load at ${width}px`)
    }
    const layouts = []
    for (const width of [1920, 1440, 1200, 900, 768, 577, 576, 402, 320]) layouts.push(await inspect(width))
    for (const layout of layouts) {
      assert.equal(layout.cards, 4)
      assert.ok(layout.right <= layout.clientWidth, JSON.stringify(layout))
      assert.ok(layout.first.height >= 308, JSON.stringify(layout))
    }
    const desktop = layouts[0]
    assert.deepEqual(desktop.authors, ['Алена Хохрякова', 'Андрей Кудрявцев', 'Артур Мурадян', 'Илья Цветков'])
    assert.ok(Math.abs(desktop.x - 130) < 1 && Math.abs(desktop.y - 5095) < 1, JSON.stringify(desktop))
    assert.ok(Math.abs(desktop.y - desktop.videoBottom - 120) < 1)
    assert.ok(Math.abs(desktop.width - 1660) < 1 && Math.abs(desktop.height - 395) < 1)
    assert.equal(desktop.visibleCards, 4)
    assert.ok(Math.abs(desktop.first.x) < 1 && Math.abs(desktop.first.y - 87) < 1)
    assert.ok(Math.abs(desktop.first.width - 400) < 1 && Math.abs(desktop.first.height - 308) < 1)
    assert.ok(Math.abs(desktop.second.x - 420) < 1 && Math.abs(desktop.fourth.x - 1260) < 1)
    assert.ok(Math.abs(desktop.avatar.x - 307) < 1 && Math.abs(desktop.avatar.y - 117) < 1)
    assert.ok(Math.abs(desktop.rating.x - 40) < 1 && Math.abs(desktop.rating.y - 335) < 1)
    assert.ok(Math.abs(desktop.previous.x - 1552) < 1 && Math.abs(desktop.next.x - 1613) < 1)
    const mobile = layouts[7]
    assert.ok(Math.abs(mobile.x - 20) < 1 && Math.abs(mobile.y - mobile.videoBottom - 60) < 1, JSON.stringify(mobile))
    assert.ok(Math.abs(mobile.width - 362) < 1 && Math.abs(mobile.height - 440) < 1)
    assert.equal(mobile.visibleCards, 1)
    assert.ok(Math.abs(mobile.first.y - 65) < 1 && Math.abs(mobile.first.width - 362) < 1)
    assert.ok(Math.abs(mobile.avatar.x - 270) < 1 && Math.abs(mobile.avatar.y - 95) < 1)
    assert.ok(Math.abs(mobile.rating.x - 30) < 1 && Math.abs(mobile.rating.y - 313) < 1)
    assert.ok(Math.abs(mobile.previous.x - 127) < 1 && Math.abs(mobile.previous.y - 393) < 1)
    assert.ok(Math.abs(mobile.next.x - 188) < 1 && Math.abs(mobile.next.y - 393) < 1)
    await inspect(402)
    const activeIndex = () => evaluate("document.querySelector('.customer-reviews__viewport').swiper.realIndex")
    const initial = await activeIndex()
    await evaluate("document.querySelector('.customer-reviews__next').click()")
    await pause(450)
    assert.notEqual(await activeIndex(), initial)
    await evaluate("document.querySelector('.customer-reviews__previous').click()")
    await pause(450)
    assert.equal(await activeIndex(), initial)
    for (const width of [402, 320]) {
      await inspect(width)
      const heights = []
      for (let index = 0; index < 4; index += 1) {
        heights.push(await evaluate(`(() => {
          const section = document.querySelector('.customer-reviews')
          const card = section.querySelector('.customer-reviews__card.swiper-slide-active')
          const rating = card.querySelector('.customer-reviews__rating')
          return { card: card.getBoundingClientRect().height, section: section.getBoundingClientRect().height, fits: rating.getBoundingClientRect().bottom <= card.getBoundingClientRect().bottom - 20 }
        })()`))
        await evaluate("document.querySelector('.customer-reviews__next').click()")
        await pause(450)
      }
      assert.ok(heights.every(({ fits }) => fits), `Review content should fit at ${width}px: ${JSON.stringify(heights)}`)
      assert.equal(new Set(heights.map(({ card }) => card)).size, 1, `Review cards should have one height at ${width}px: ${JSON.stringify(heights)}`)
      assert.equal(new Set(heights.map(({ section }) => section)).size, 1, `Review section should not jump at ${width}px: ${JSON.stringify(heights)}`)
    }
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
