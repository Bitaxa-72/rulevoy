import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

test('offers page shows its breadcrumbs and title with shared shell on desktop and mobile', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-offers-page-'))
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
    const capture = async (filename, clip) => {
      if (!process.env.OFFERS_SCREENSHOT_DIR) return
      const response = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { ...clip, scale: 1 } })
      await writeFile(join(process.env.OFFERS_SCREENSHOT_DIR, filename), Buffer.from(response.result.data, 'base64'))
    }
    const settleAnimations = async () => {
      await send('Runtime.evaluate', {
        expression: `Promise.all([...document.querySelectorAll('.offers__answer')].flatMap((answer) => answer.getAnimations().map((animation) => animation.finished.catch(() => {}))))`,
        awaitPromise: true
      })
    }
    const inspect = async (width) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: width <= 576 })
      await send('Runtime.evaluate', { expression: 'window.__inspectionCycle = true' })
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}offers.html` })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const response = await send('Runtime.evaluate', {
          expression: `(() => {
            const breadcrumb = document.querySelector('.breadcrumbs')
            const heading = document.querySelector('main h1')
            const footer = document.querySelector('.footer')
            if (window.__inspectionCycle || !breadcrumb || !heading || !footer || document.fonts.status !== 'loaded') return null
            const box = (element) => {
              const rect = element.getBoundingClientRect()
              return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height, right: rect.right }
            }
            return {
              title: document.title,
              breadcrumb: box(breadcrumb), breadcrumbText: breadcrumb.textContent.trim(),
              home: breadcrumb.querySelector('a')?.getAttribute('href'),
              heading: box(heading), headingText: heading.textContent.trim(),
              headingSize: getComputedStyle(heading).fontSize,
              sections: document.querySelectorAll('main section').length,
              active: [...document.querySelectorAll('.offers__active .offers__item')].map((item) => item.open),
              completed: [...document.querySelectorAll('.offers__completed .offers__item')].map((item) => item.open),
              completedSection: box(document.querySelector('.offers__completed')),
              firstItem: box(document.querySelector('.offers__active .offers__question')),
              completedHeading: box(document.querySelector('.offers__completed-heading')),
              links: [
                document.querySelector('.menu__link[href="./offers.html"]'),
                document.querySelector('.mobile-menu__link[href="./offers.html"]'),
                document.querySelector('.footer__link[href="./offers.html"]')
              ].map((link) => link?.textContent.trim()),
              footer: box(footer),
              viewport: document.documentElement.clientWidth,
              pageWidth: document.documentElement.scrollWidth
            }
          })()`,
          returnByValue: true
        })
        const result = response.result?.result?.value
        if (result) return result
        await pause(50)
      }
      assert.fail(`Offers page loaded at ${width}px`)
    }
    const desktop = await inspect(1920)
    assert.equal(desktop.title, 'Акции — Автосервис «Рулевой»')
    assert.equal(desktop.breadcrumbText, 'Главная / Акции')
    assert.equal(desktop.home, './index.html')
    assert.equal(desktop.headingText, 'Акции')
    assert.equal(desktop.sections, 2)
    assert.deepEqual(desktop.active, [false, false, true, false, false, false, false, false])
    assert.deepEqual(desktop.completed, Array(11).fill(false))
    assert.ok(Math.abs(desktop.firstItem.x - 130) <= 1 && Math.abs(desktop.firstItem.y - 383) <= 1)
    assert.deepEqual(desktop.links, ['Акции', 'Акции', 'Акции'])
    assert.ok(Math.abs(desktop.breadcrumb.x - 131) <= 1 && Math.abs(desktop.breadcrumb.y - 207) <= 1)
    assert.ok(Math.abs(desktop.heading.x - 130) <= 1 && Math.abs(desktop.heading.y - 277) <= 1)
    assert.equal(desktop.headingSize, '52px')
    assert.ok(Math.abs(desktop.footer.y - desktop.completedSection.y - desktop.completedSection.height - 120) <= 1, `desktop footer gap ${desktop.footer.y - desktop.completedSection.y - desktop.completedSection.height}`)
    await capture('offers-desktop-initial.png', { x: 0, y: 260, width: 1920, height: 1160 })
    const desktopBanner = (await send('Runtime.evaluate', { expression: `(() => { const rect = document.querySelector('.offers__banner').getBoundingClientRect(); const heading = document.querySelector('.offers__completed-heading').getBoundingClientRect(); return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height, completedY: heading.y + scrollY } })()`, returnByValue: true })).result.result.value
    assert.equal(desktopBanner.x, 130)
    assert.ok(Math.abs(desktopBanner.y - 690) <= 1)
    assert.equal(desktopBanner.width, 1660)
    assert.equal(desktopBanner.height, 225)
    assert.ok(Math.abs(desktopBanner.completedY - 1550) <= 1, `desktop completed heading y ${desktopBanner.completedY}`)
    await capture('offers-desktop-open.png', { x: 0, y: 360, width: 1920, height: 1080 })
    for (const width of [1200, 768, 402, 320]) {
      const layout = await inspect(width)
      assert.ok(layout.pageWidth <= layout.viewport, `${width}px horizontal overflow`)
      assert.ok(layout.heading.y >= layout.breadcrumb.y + layout.breadcrumb.height, `${width}px heading overlaps breadcrumbs`)
      assert.ok(layout.heading.right <= layout.viewport, `${width}px heading exceeds viewport`)
      assert.ok(layout.footer.y >= layout.heading.y + layout.heading.height, `${width}px footer overlaps heading`)
      assert.equal(layout.sections, 2)
      assert.deepEqual(layout.active, [false, false, true, false, false, false, false, false])
      assert.deepEqual(layout.completed, Array(11).fill(false))
      const expandedLayout = (await send('Runtime.evaluate', {
        expression: `(() => {
          const banner = document.querySelector('.offers__banner').getBoundingClientRect()
          const title = document.querySelector('.offers__banner-title').getBoundingClientRect()
          const image = document.querySelector('.offers__banner-photo img')
          const question = document.querySelectorAll('.offers__active .offers__question')[2].getBoundingClientRect()
          return { x: banner.x, y: banner.y + scrollY, right: banner.right, bottom: banner.bottom, titleBottom: title.bottom, questionY: question.y + scrollY, questionHeight: question.height, viewport: document.documentElement.clientWidth, pageWidth: document.documentElement.scrollWidth, imageLoaded: image.complete && image.naturalWidth > 0 }
        })()`, returnByValue: true
      })).result.result.value
      assert.ok(expandedLayout.pageWidth <= expandedLayout.viewport, `${width}px expanded overflow`)
      assert.ok(expandedLayout.right <= expandedLayout.viewport, `${width}px banner overflow`)
      assert.ok(expandedLayout.titleBottom <= expandedLayout.bottom, `${width}px banner title clipped`)
      assert.equal(expandedLayout.imageLoaded, true, `${width}px image load`)
      if (width === 402) assert.ok(Math.abs(expandedLayout.y - 546) <= 1, `402px expanded ${JSON.stringify(expandedLayout)}`)
    }
    const mobile = await inspect(402)
    assert.equal(mobile.heading.x, 20)
    assert.equal(mobile.heading.y, 126)
    assert.equal(mobile.headingSize, '36px')
    assert.ok(Math.abs(mobile.footer.y - mobile.completedSection.y - mobile.completedSection.height - 60) <= 1, `mobile footer gap ${mobile.footer.y - mobile.completedSection.y - mobile.completedSection.height}`)
    assert.ok(Math.abs(mobile.firstItem.x - 20) <= 1 && Math.abs(mobile.firstItem.y - 199) <= 1)
    await capture('offers-mobile-initial.png', { x: 0, y: 80, width: 402, height: 1000 })
    const click = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.result?.value
    const initial = await click(`(() => {
      const item = document.querySelectorAll('.offers__active .offers__item')[2]
      return { open: item.open, animation: item.querySelector('.offers__answer').getAnimations().length, banner: Boolean(item.querySelector('.offers__banner')) }
    })()`)
    assert.deepEqual(initial, { open: true, animation: 0, banner: true })
    const closing = await click(`(() => {
      const item = document.querySelectorAll('.offers__active .offers__item')[2]
      item.querySelector('summary').click()
      return { open: item.open, animation: item.querySelector('.offers__answer').getAnimations().length, banner: Boolean(item.querySelector('.offers__banner')) }
    })()`)
    assert.deepEqual(closing, { open: true, animation: 1, banner: true })
    await settleAnimations()
    const opened = await click(`(() => {
      const item = document.querySelectorAll('.offers__active .offers__item')[2]
      item.querySelector('summary').click()
      return { open: item.open, animation: item.querySelector('.offers__answer').getAnimations().length, banner: Boolean(item.querySelector('.offers__banner')) }
    })()`)
    assert.deepEqual(opened, { open: true, animation: 1, banner: true })
    await settleAnimations()
    const mobileCompletedY = await click(`document.querySelector('.offers__completed-heading').getBoundingClientRect().y + scrollY`)
    assert.ok(Math.abs(mobileCompletedY - 1666) <= 1, `mobile completed heading y ${mobileCompletedY}`)
    await capture('offers-mobile-open.png', { x: 0, y: 160, width: 402, height: 1120 })
    const switched = await click(`(() => {
      document.querySelector('.offers__completed .offers__item summary').click()
      return { activeAnimating: document.querySelectorAll('.offers__active .offers__item')[2].querySelector('.offers__answer').getAnimations().length, completed: document.querySelector('.offers__completed .offers__item').open }
    })()`)
    assert.deepEqual(switched, { activeAnimating: 0, completed: true })
    await settleAnimations()
    const settled = await click(`(() => ({ active: document.querySelectorAll('.offers__active .offers__item')[2].open, completed: document.querySelector('.offers__completed .offers__item').open }))()`)
    assert.deepEqual(settled, { active: true, completed: true })
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
