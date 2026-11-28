import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

test('blog follows the desktop and mobile listing, filters and reveal flow', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-blog-'))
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
    const inspect = async (width) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width <= 576 })
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}blog.html` })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const response = await send('Runtime.evaluate', {
          expression: `(() => {
            const blog = document.querySelector('.blog')
            const footer = document.querySelector('.footer')
            if (!blog || !footer || document.fonts.status !== 'loaded') return null
            const box = (element) => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y + scrollY, width: r.width, height: r.height } }
            return {
              heading: document.querySelector('main h1')?.textContent.trim(),
              crumbs: document.querySelector('.breadcrumbs')?.textContent.trim(),
              filters: [...blog.querySelectorAll('.blog__filter')].map((button) => button.textContent.trim()),
              cards: [...blog.querySelectorAll('.blog__card')].map((card) => ({ box: box(card), visible: getComputedStyle(card).display !== 'none', image: card.querySelector('img')?.complete && card.querySelector('img')?.naturalWidth > 0, textEnd: box(card.querySelector('.blog__summary')).y + box(card.querySelector('.blog__summary')).height, actionY: box(card.querySelector('.blog__action')).y })),
              more: getComputedStyle(blog.querySelector('.blog__more')).display,
              footer: box(footer),
              link: document.querySelector('.footer__link[href="./blog.html"]')?.textContent.trim(),
              viewport: document.documentElement.clientWidth,
              pageWidth: document.documentElement.scrollWidth
            }
          })()`,
          returnByValue: true
        })
        if (response.result?.result?.value) return response.result.result.value
        await pause(50)
      }
      assert.fail(`Blog did not load at ${width}px`)
    }
    const capture = async (name, width, height) => {
      if (!process.env.BLOG_SCREENSHOT_DIR) return
      const response = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } })
      await writeFile(join(process.env.BLOG_SCREENSHOT_DIR, name), Buffer.from(response.result.data, 'base64'))
    }
    const desktop = await inspect(1920)
    await capture('blog-desktop.png', 1920, 1750)
    assert.equal(desktop.heading, 'Блог')
    assert.equal(desktop.crumbs, 'Главная / Блог')
    assert.deepEqual(desktop.filters, ['Все статьи', 'Полезные статьи', 'О сервисе'])
    assert.equal(desktop.cards.length, 8)
    assert.equal(desktop.cards.filter((card) => card.visible).length, 8)
    assert.ok(desktop.cards.every((card) => card.image))
    assert.ok(Math.abs(desktop.cards[0].box.x - 130) <= 1, JSON.stringify(desktop.cards[0].box))
    assert.ok(Math.abs(desktop.cards[0].box.y - 470) <= 1, JSON.stringify(desktop.cards[0].box))
    assert.ok(Math.abs(desktop.cards[4].box.y - 1092) <= 1)
    assert.ok(Math.abs(desktop.footer.y - desktop.cards[7].box.y - desktop.cards[7].box.height - 120) <= 1, `footer ${desktop.footer.y}, card ${JSON.stringify(desktop.cards[7].box)}`)
    assert.equal(desktop.link, 'Блог')
    assert.equal(desktop.more, 'none')
    for (const width of [768, 402, 320]) {
      const state = await inspect(width)
      assert.ok(state.pageWidth <= state.viewport, `Horizontal overflow at ${width}px`)
      if (width === 402) {
        await capture('blog-mobile.png', 402, 1600)
        assert.equal(state.cards.filter((card) => card.visible).length, 4)
        assert.ok(Math.abs(state.cards[0].box.x - 20) <= 1)
        assert.ok(Math.abs(state.cards[0].box.y - 438) <= 1)
        assert.ok(state.cards.filter((card) => card.visible).every((card) => card.actionY - card.textEnd >= 20), 'Blog actions must not overlap summaries')
        assert.ok(state.more !== 'none')
        await send('Runtime.evaluate', { expression: `document.querySelector('.blog__more').click()` })
        const shown = (await send('Runtime.evaluate', { expression: `[...document.querySelectorAll('.blog__card')].filter((card) => getComputedStyle(card).display !== 'none').length`, returnByValue: true })).result.result.value
        assert.equal(shown, 8)
        await send('Runtime.evaluate', { expression: `document.querySelector('.blog__filter[data-category="about"]').click()` })
        const filtered = (await send('Runtime.evaluate', { expression: `({ active: document.querySelector('.blog__filter[aria-pressed="true"]')?.dataset.category, visible: [...document.querySelectorAll('.blog__card')].filter((card) => getComputedStyle(card).display !== 'none').length, empty: getComputedStyle(document.querySelector('.blog__empty')).display })`, returnByValue: true })).result.result.value
        assert.equal(filtered.active, 'about')
        assert.equal(filtered.visible, 0)
        assert.notEqual(filtered.empty, 'none')
      }
    }
  } finally {
    socket?.close()
    chrome?.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  }
})
