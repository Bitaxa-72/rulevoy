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

test('video reviews follow booking, match both frames and switch the visible poster', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-video-reviews-test-'))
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
          const section = document.querySelector('.video-reviews')
          if (!section || document.fonts.status !== 'loaded') return null
          const images = [...section.querySelectorAll('img')].filter((image) => !image.closest('[data-carousel-clone]'))
          if (images.some((image) => !image.complete || !image.naturalWidth)) return null
          const outer = section.getBoundingClientRect()
          const rect = (selector) => { const r = section.querySelector(selector).getBoundingClientRect(); return { x: r.x - outer.x, y: r.y - outer.y, width: r.width, height: r.height } }
          const viewport = section.querySelector('.video-reviews__viewport').getBoundingClientRect()
          return { x: outer.x, right: outer.right, y: outer.y + scrollY, width: outer.width, height: outer.height, bookingBottom: document.querySelector('.repair-booking').getBoundingClientRect().bottom + scrollY, clientWidth: document.documentElement.clientWidth, images: images.length, cards: section.querySelectorAll('.video-reviews__card:not([data-carousel-clone])').length, visibleCards: [...section.querySelectorAll('.video-reviews__card')].filter((card) => { const bounds = card.getBoundingClientRect(); return bounds.left < viewport.right - 1 && bounds.right > viewport.left + 1 }).length, heading: rect('.video-reviews__heading'), first: rect('.video-reviews__card'), firstPoster: rect('.video-reviews__poster'), play: rect('.video-reviews__play'), second: rect('.video-reviews__card:nth-child(2)'), third: rect('.video-reviews__card:nth-child(3)'), previous: rect('.video-reviews__previous'), next: rect('.video-reviews__next') }
        })()`)
        if (result) return result
        await pause(50)
      }
      assert.fail(`Video reviews did not load at ${width}px`)
    }
    const layouts = []
    for (const width of [1920, 1440, 1200, 900, 768, 577, 576, 402, 320]) layouts.push(await inspect(width))
    for (const layout of layouts) {
      assert.ok(layout.right <= layout.clientWidth, `Video reviews overflow: ${JSON.stringify(layout)}`)
      assert.equal(layout.cards, 3)
      assert.equal(layout.images, 11)
      assert.ok(Math.abs(layout.play.x + layout.play.width / 2 - layout.first.x - layout.first.width / 2) < 1)
      assert.ok(Math.abs(layout.play.y + layout.play.height / 2 - layout.first.y - layout.first.height / 2) < 1)
    }
    const desktop = layouts[0]
    assert.ok(Math.abs(desktop.x - 130) < 1 && Math.abs(desktop.y - 4579) < 1, JSON.stringify(desktop))
    assert.ok(Math.abs(desktop.width - 1660) < 1 && Math.abs(desktop.height - 396) < 1)
    assert.equal(desktop.visibleCards, 3)
    assert.ok(Math.abs(desktop.heading.x) < 1 && Math.abs(desktop.heading.y) < 1)
    assert.ok(Math.abs(desktop.first.x) < 1 && Math.abs(desktop.first.y - 87) < 1)
    assert.ok(Math.abs(desktop.first.width - 540) < 1 && Math.abs(desktop.first.height - 309) < 1)
    assert.ok(Math.abs(desktop.firstPoster.x - 8) < 1 && Math.abs(desktop.firstPoster.y - 95) < 1)
    assert.ok(Math.abs(desktop.firstPoster.width - 525) < 1 && Math.abs(desktop.firstPoster.height - 294) < 1)
    assert.ok(Math.abs(desktop.play.x - 230) < 1 && Math.abs(desktop.play.y - 202) < 1)
    assert.ok(Math.abs(desktop.second.x - 560) < 1 && Math.abs(desktop.third.x - 1120) < 1)
    assert.ok(Math.abs(desktop.previous.x - 1552) < 1 && Math.abs(desktop.next.x - 1613) < 1)
    const mobile = layouts[7]
    assert.ok(Math.abs(mobile.x - 20) < 1 && Math.abs(mobile.y - mobile.bookingBottom - 60) < 1, JSON.stringify(mobile))
    assert.ok(Math.abs(mobile.width - 362) < 1 && Math.abs(mobile.height - 381) < 1)
    assert.equal(mobile.visibleCards, 1)
    assert.ok(Math.abs(mobile.first.y - 65) < 1 && Math.abs(mobile.first.height - 249) < 1)
    assert.ok(Math.abs(mobile.firstPoster.x - 8) < 1 && Math.abs(mobile.firstPoster.y - 73) < 1)
    assert.ok(Math.abs(mobile.firstPoster.width - 346) < 1 && Math.abs(mobile.firstPoster.height - 233) < 1)
    assert.ok(Math.abs(mobile.play.x - 151) < 1 && Math.abs(mobile.play.y - 160) < 1)
    assert.ok(Math.abs(mobile.previous.x - 127) < 1 && Math.abs(mobile.previous.y - 334) < 1)
    assert.ok(Math.abs(mobile.next.x - 188) < 1 && Math.abs(mobile.next.y - 334) < 1)
    await inspect(1920)
    const hoverTarget = await evaluate(`(() => {
      const button = document.querySelector('.video-reviews__play')
      button.scrollIntoView({ block: 'center' })
      const rect = button.getBoundingClientRect()
      const icon = button.querySelector('.video-reviews__play-icon--hover')
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, src: icon?.currentSrc, opacity: icon ? getComputedStyle(icon).opacity : null }
    })()`)
    assert.ok(hoverTarget.src?.endsWith('/play-hover.svg'))
    assert.equal(hoverTarget.opacity, '0')
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hoverTarget.x, y: hoverTarget.y })
    await pause(230)
    assert.equal(await evaluate(`getComputedStyle(document.querySelector('.video-reviews__play-icon--hover')).opacity`), '1')
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 })
    await pause(230)
    assert.equal(await evaluate(`getComputedStyle(document.querySelector('.video-reviews__play-icon--hover')).opacity`), '0')
    await inspect(402)
    const activeIndex = () => evaluate("document.querySelector('.video-reviews__viewport').swiper.realIndex")
    const initial = await activeIndex()
    await evaluate("document.querySelector('.video-reviews__next').click()")
    await pause(450)
    const afterNext = await activeIndex()
    assert.notEqual(afterNext, initial)
    await evaluate("document.querySelector('.video-reviews__previous').click()")
    await pause(450)
    assert.equal(await activeIndex(), initial)
    const feedback = await evaluate(`(() => {
      document.querySelector('.video-reviews__card.swiper-slide-active .video-reviews__play').click()
      const notice = document.querySelector('.video-reviews__card.swiper-slide-active .video-reviews__notice')
      return { visible: !notice.hidden, text: notice.textContent.trim() }
    })()`)
    assert.equal(feedback.visible, true)
    assert.match(feedback.text, /пока недоступен/)
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
