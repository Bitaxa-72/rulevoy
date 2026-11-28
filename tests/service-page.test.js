import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

test('service detail page contains its shared shell, breadcrumbs, title, cards and description', async () => {
  const [page, breadcrumbs, script, desktopMenu, mobileMenu, footer, services] = await Promise.all([
    readFile(join(root, 'service.html'), 'utf8'),
    readFile(join(root, 'assets/components/breadcrumbs/service-breadcrumbs.html'), 'utf8'),
    readFile(join(root, 'assets/main.js'), 'utf8'),
    readFile(join(root, 'assets/components/menu/menu.html'), 'utf8'),
    readFile(join(root, 'assets/components/mobile-menu/mobile-menu.html'), 'utf8'),
    readFile(join(root, 'assets/components/footer/footer.html'), 'utf8'),
    readFile(join(root, 'assets/components/services/services.html'), 'utf8')
  ])

  assert.match(page, /data-page="service"/)
  assert.match(page, /data-component="header"[\s\S]*data-component="menu"[\s\S]*data-component="service-breadcrumbs"[\s\S]*Слесарный ремонт автомобиля[\s\S]*data-component="footer"/)
  assert.match(page, /data-component="service-cards"/)
  assert.match(page, /data-component="service-description"/)
  assert.match(page, /data-component="completed-works"/)
  assert.match(page, /data-component="faq"/)
  assert.match(page, /data-component="repair-booking"/)
  assert.doesNotMatch(page, /data-component="(?:services|certificates|contacts|hero|about-service)"/)
  assert.match(breadcrumbs, /href="\.\/index\.html">Главная/)
  assert.match(breadcrumbs, /href="\.\/index\.html#services">Услуги/)
  assert.match(breadcrumbs, /aria-current="page">\/ Слесарный ремонт автомобиля/)
  assert.match(script, /'service-breadcrumbs': serviceBreadcrumbsTemplate/)
  for (const template of [desktopMenu, mobileMenu, footer]) {
    assert.match(template, /href="\.\/service\.html">Слесарный ремонт<\/a>/)
  }
  assert.match(services, /href="\.\/service\.html"[^>]*>ПОДРОБНЕЕ<\/a>/)
})

test('service detail breadcrumbs and heading align without mobile overflow', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-service-page-'))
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
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false })
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}service.html` })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const response = await send('Runtime.evaluate', {
          expression: `(() => {
            const breadcrumb = document.querySelector('.breadcrumbs')
            const heading = document.querySelector('.service-page__heading')
            const booking = document.querySelector('.repair-booking')
            const footer = document.querySelector('.footer')
            if (!breadcrumb || !heading || !booking || !footer || document.fonts.status !== 'loaded') return null
            const headingRange = document.createRange()
            headingRange.selectNodeContents(heading)
            const box = (item) => {
              const rect = item.getBoundingClientRect()
              return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height }
            }
            return {
              breadcrumb: box(breadcrumb), heading: box(heading),
              headingLines: headingRange.getClientRects().length,
              headingFontSize: getComputedStyle(heading).fontSize,
              headingLineHeight: getComputedStyle(heading).lineHeight,
              links: [...breadcrumb.querySelectorAll('a')].map((link) => link.getAttribute('href')),
              current: breadcrumb.querySelector('[aria-current="page"]').textContent.trim(),
              viewport: document.documentElement.clientWidth,
              pageWidth: document.documentElement.scrollWidth,
              mainSections: document.querySelectorAll('main section').length,
              footer: Boolean(footer),
              bookingBottom: box(booking).y + box(booking).height,
              footerTop: box(footer).y
            }
          })()`,
          returnByValue: true
        })
        const result = response.result?.result?.value
        if (result) return result
        await pause(50)
      }
      assert.fail(`Service page loaded at ${width}px`)
    }
    const desktop = await inspect(1920)
    assert.deepEqual(desktop.links, ['./index.html', './index.html#services'])
    assert.equal(desktop.current, '/ Слесарный ремонт автомобиля')
    assert.equal(desktop.mainSections, 5)
    assert.ok(desktop.footer)
    assert.ok(desktop.footerTop - desktop.bookingBottom >= 60, `1920px footer overlaps booking: ${JSON.stringify(desktop)}`)
    assert.ok(Math.abs(desktop.breadcrumb.x - 131) <= 1 && Math.abs(desktop.breadcrumb.y - 207) <= 1, JSON.stringify(desktop))
    assert.ok(Math.abs(desktop.heading.x - 130) <= 1 && Math.abs(desktop.heading.y - 277) <= 1, JSON.stringify(desktop))
    assert.equal(desktop.heading.width, 1160)
    assert.equal(desktop.heading.height, 66)
    assert.equal(desktop.headingLines, 1)
    assert.equal(desktop.headingFontSize, '52px')
    assert.equal(desktop.headingLineHeight, '66px')
    for (const width of [1200, 768, 576, 417, 375, 320]) {
      const mobile = await inspect(width)
      assert.ok(mobile.pageWidth <= mobile.viewport, `${width}px horizontal overflow: ${JSON.stringify(mobile)}`)
      assert.ok(mobile.footerTop - mobile.bookingBottom >= 60, `${width}px footer overlaps booking: ${JSON.stringify(mobile)}`)
      assert.ok(mobile.heading.y >= mobile.breadcrumb.y + mobile.breadcrumb.height, JSON.stringify(mobile))
      if (width === 417) {
        assert.equal(mobile.heading.x, 20)
        assert.equal(mobile.heading.y, 126)
        assert.equal(mobile.heading.width, 246)
        assert.equal(mobile.heading.height, 141)
        assert.equal(mobile.headingLines, 3)
        assert.equal(mobile.headingFontSize, '36px')
        assert.equal(mobile.headingLineHeight, '47px')
      }
    }
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
