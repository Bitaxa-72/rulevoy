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
const routes = ['index.html', 'about.html', 'service.html', 'guarantees.html', 'multimedia.html', 'offers.html', 'contacts.html', 'vacancy-master.html', 'blog.html', 'article.html', 'sitemap.html']

test('site map links every available page and shared navigation reaches it', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-site-navigation-'))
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
      const response = await send('Runtime.evaluate', { expression, returnByValue: true })
      if (response.result?.exceptionDetails) throw new Error(response.result.exceptionDetails.text)
      return response.result?.result?.value
    }
    const navigate = async (route, selector) => {
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}${route}` })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (await evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)) return
        await pause(50)
      }
      assert.fail(`${route}: ${selector} did not load`)
    }

    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await navigate('index.html', '.footer__sitemap')
    assert.equal(await evaluate("document.querySelector('.footer__sitemap').getAttribute('href')"), './sitemap.html')
    await evaluate("document.querySelector('.footer__sitemap').click()")
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await evaluate("location.pathname.endsWith('/sitemap.html') && Boolean(document.querySelector('.sitemap'))")) break
      await pause(50)
    }
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await evaluate("getComputedStyle(document.querySelector('.sitemap__link')).color === 'rgb(18, 59, 99)'")) break
      await pause(50)
    }
    assert.equal(await evaluate("document.querySelector('.sitemap__heading')?.textContent.trim()"), 'Карта сайта')
    const links = await evaluate("[...document.querySelectorAll('.sitemap a[href]')].map((link) => new URL(link.href).pathname.split('/').pop())")
    assert.deepEqual([...new Set(links)].sort(), routes.sort())
    assert.equal(await evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), true)
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.sitemap__link')).color"), 'rgb(18, 59, 99)')
    if (process.env.SITE_NAV_SCREENSHOT) {
      await send('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true })
      const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
      await writeFile(join(tmpdir(), 'rulevoy-sitemap-desktop.png'), Buffer.from(capture.result.data, 'base64'))
    }

    await navigate('about.html', '.vacancies__card')
    assert.equal(await evaluate("document.querySelector('#vacancy-master .vacancies__more').getAttribute('href')"), './vacancy-master.html')
    assert.equal(await evaluate("document.querySelector('.menu__submenu--jobs a').getAttribute('href')"), './vacancy-master.html')
    assert.equal(await evaluate("document.querySelector('.mobile-menu__submenu#mobile-jobs a').getAttribute('href')"), './vacancy-master.html')
    assert.equal(await evaluate("document.querySelector('.footer__column--jobs a').getAttribute('href')"), './vacancy-master.html')
    await evaluate("document.querySelector('#vacancy-master .vacancies__more').click()")
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await evaluate("location.pathname.endsWith('/vacancy-master.html') && Boolean(document.querySelector('.vacancy-detail'))")) break
      await pause(50)
    }
    assert.equal(await evaluate("location.pathname.endsWith('/vacancy-master.html')"), true)
    await evaluate("document.querySelector('.footer__link[href=\"./index.html#diagnostics\"]').click()")
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await evaluate("location.pathname.endsWith('/index.html') && Boolean(document.querySelector('#diagnostics'))")) break
      await pause(50)
    }
    assert.equal(await evaluate("document.querySelector('#diagnostics .services__tab').getAttribute('aria-expanded')"), 'true')
    assert.equal(await evaluate("document.querySelector('#diagnostics').getBoundingClientRect().top < innerHeight"), true)

    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false })
    await navigate('sitemap.html', '.sitemap__groups')
    assert.equal(await evaluate('document.documentElement.scrollWidth <= document.documentElement.clientWidth'), true)
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.sitemap__groups')).gridTemplateColumns.split(' ').length"), 1)
    if (process.env.SITE_NAV_SCREENSHOT) {
      await send('Runtime.evaluate', { expression: 'document.fonts.ready', awaitPromise: true })
      const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
      await writeFile(join(tmpdir(), 'rulevoy-sitemap-mobile.png'), Buffer.from(capture.result.data, 'base64'))
    }
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await evaluate("Boolean(document.querySelector('.footer__column--jobs .footer__link[href=\"./about.html#vacancy-cashier\"]'))")) break
      await pause(50)
    }
    await evaluate("document.querySelector('.footer__column--jobs .footer__link[href=\"./about.html#vacancy-cashier\"]').click()")
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await evaluate("location.pathname.endsWith('/about.html') && Boolean(document.querySelector('#vacancy-cashier'))")) break
      await pause(50)
    }
    await pause(100)
    const cashierTop = await evaluate("document.querySelector('#vacancy-cashier').getBoundingClientRect().top")
    assert.ok(cashierTop >= 82 && cashierTop < 844, `Cashier vacancy is outside the mobile viewport: ${cashierTop}`)
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
