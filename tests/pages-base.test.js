import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

test('repository-path deployment loads assets and links between pages', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-pages-base-'))
  const server = await createServer({ root, base: '/rulevoy/', server: { host: '127.0.0.1', port: 0 } })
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
    const site = server.resolvedUrls.local[0]
    for (const route of ['index.html', 'article.html', 'offers.html']) {
      await send('Page.navigate', { url: new URL(route, site).href })
      let state
      for (let attempt = 0; attempt < 100; attempt += 1) {
        state = await evaluate(`(() => {
          if (!document.querySelector('.header') || !document.querySelector('.footer')) return null
          const assets = [...document.querySelectorAll('img[src], source[srcset]')].map((image) => image.getAttribute('src') || image.getAttribute('srcset')).filter((path) => path.includes('/assets/'))
          const logo = document.querySelector('.header img')
          return { path: location.pathname, assets, logoLoaded: logo?.complete && logo.naturalWidth > 0 }
        })()`)
        if (state?.logoLoaded) break
        await pause(50)
      }
      assert.equal(state.path, `/rulevoy/${route}`)
      assert.ok(state.assets.length > 10, `${route}: missing image assets`)
      assert.ok(state.assets.every((path) => path.startsWith('/rulevoy/assets/')), `${route}: ${state.assets.find((path) => !path.startsWith('/rulevoy/assets/'))}`)
      assert.equal(state.logoLoaded, true)
    }
    await send('Page.navigate', { url: new URL('sitemap.html', site).href })
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await evaluate(`Boolean(document.querySelector('a[href="./article.html"]'))`)) break
      await pause(50)
    }
    await evaluate(`document.querySelector('a[href="./article.html"]').click()`)
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await evaluate(`location.pathname === '/rulevoy/article.html' && Boolean(document.querySelector('.article'))`)) break
      await pause(50)
    }
    assert.equal(await evaluate('location.pathname'), '/rulevoy/article.html')
    await send('Emulation.setDeviceMetricsOverride', { width: 402, height: 824, deviceScaleFactor: 1, mobile: true })
    await send('Page.navigate', { url: new URL('index.html', site).href })
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await evaluate(`Boolean(document.querySelector('.mobile-menu__services-toggle'))`)) break
      await pause(50)
    }
    await evaluate(`document.querySelector('.header__menu').click()`)
    await evaluate(`document.querySelector('.mobile-menu__services-toggle').click()`)
    const icons = await evaluate(`[
      document.querySelector('.header__menu-icon').getAttribute('src'),
      document.querySelector('.mobile-menu__services-arrow').getAttribute('src')
    ]`)
    assert.deepEqual(icons, ['/rulevoy/assets/images/header/close.svg', '/rulevoy/assets/images/mobile-menu/arrow-up.svg'])
  } finally {
    socket?.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
