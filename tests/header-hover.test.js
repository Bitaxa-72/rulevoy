import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const projectRoot = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

async function connect(profile) {
  const chrome = spawn(chromePath, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    'about:blank'
  ], { stdio: 'ignore' })
  let port
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0])
      break
    } catch {
      await pause(50)
    }
  }
  assert.ok(port, 'Chrome debugging port became available')
  const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
  const page = tabs.find((tab) => tab.type === 'page')
  assert.ok(page, 'Chrome opened a page')
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  let nextId = 0
  const pending = new Map()
  socket.addEventListener('message', (event) => {
    const response = JSON.parse(event.data)
    const callback = pending.get(response.id)
    if (callback) {
      pending.delete(response.id)
      callback(response)
    }
  })
  const send = (method, params = {}) => new Promise((resolve) => {
    const id = ++nextId
    pending.set(id, resolve)
    socket.send(JSON.stringify({ id, method, params }))
  })
  return { chrome, socket, send }
}

test('desktop header controls match their Figma hover states and recover on exit', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-hover-test-'))
  const server = await createServer({ root: projectRoot, server: { host: '127.0.0.1', port: 0 } })
  let browser

  try {
    await server.listen()
    browser = await connect(profile)
    const read = async (expression) => {
      const response = await browser.send('Runtime.evaluate', { expression, returnByValue: true })
      return response.result?.result?.value
    }
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 900, deviceScaleFactor: 1, mobile: false })
    await browser.send('Page.navigate', { url: server.resolvedUrls.local[0] })
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await read("document.readyState === 'complete' && document.fonts.status === 'loaded' && !!document.querySelector('.menu__search')")) break
      await pause(50)
    }
    const style = (selector) => read(`(() => {
      const element = document.querySelector('${selector}')
      const computed = getComputedStyle(element)
      return { color: computed.color, background: computed.backgroundColor, border: computed.borderTopColor, duration: computed.transitionDuration }
    })()`)
    const move = async (selector) => {
      const point = await read(`(() => {
        const rect = document.querySelector('${selector}').getBoundingClientRect()
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      })()`)
      await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
      await pause(30)
    }

    const requestMotion = await style('.header__button--request')
    const businessMotion = await style('.header__button--business')
    const searchMotion = await style('.menu__search')
    for (const state of [requestMotion, businessMotion, searchMotion]) {
      assert.ok(state.duration.includes('0.18s'), JSON.stringify(state))
    }
    await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await move('.header__button--request')
    assert.equal((await style('.header__button--request')).background, 'rgb(161, 57, 3)')
    await move('.header__button--business')
    assert.equal((await style('.header__button--request')).background, 'rgb(199, 69, 0)')
    const business = await style('.header__button--business')
    assert.equal(business.background, 'rgb(18, 59, 99)')
    assert.equal(business.color, 'rgb(255, 255, 255)')
    await move('.menu__search')
    const search = await style('.menu__search')
    assert.equal(search.background, 'rgb(0, 60, 102)')
    assert.equal(search.border, 'rgb(0, 60, 102)')
    const icon = await read(`(() => {
      const normal = document.querySelector('.menu__search-icon')
      const hover = document.querySelector('.menu__search-icon--hover')
      return { normal: getComputedStyle(normal).opacity, hover: hover && getComputedStyle(hover).opacity, src: hover?.getAttribute('src') }
    })()`)
    assert.equal(icon.normal, '0')
    assert.equal(icon.hover, '1')
    assert.equal(icon.src, '/assets/images/menu/search-hover.svg')
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 100, y: 100 })
    assert.equal((await style('.header__button--business')).background, 'rgba(0, 0, 0, 0)')
    assert.equal((await style('.menu__search')).background, 'rgba(0, 0, 0, 0)')
  } finally {
    if (browser) {
      await browser.send('Browser.close')
      browser.socket.close()
    }
    await server.close()
    await pause(100)
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

test('phone and callback text both dial and share callback hover feedback', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-contact-hover-test-'))
  const server = await createServer({ root: projectRoot, server: { host: '127.0.0.1', port: 0 } })
  let browser

  try {
    await server.listen()
    browser = await connect(profile)
    const read = async (expression) => {
      const response = await browser.send('Runtime.evaluate', { expression, returnByValue: true })
      return response.result?.result?.value
    }
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 900, deviceScaleFactor: 1, mobile: false })
    await browser.send('Page.navigate', { url: server.resolvedUrls.local[0] })
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await read("document.readyState === 'complete' && document.fonts.status === 'loaded' && !!document.querySelector('.header__callback')")) break
      await pause(50)
    }
    await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    const state = () => read(`(() => {
      const phone = document.querySelector('.header__phone')
      const callback = document.querySelector('.header__callback')
      return {
        phoneHref: phone.getAttribute('href'),
        callbackHref: callback.getAttribute('href'),
        phoneColor: getComputedStyle(phone).color,
        callbackColor: getComputedStyle(callback).color
      }
    })()`)
    const move = async (selector) => {
      const point = await read(`(() => {
        const rect = document.querySelector('${selector}').getBoundingClientRect()
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      })()`)
      await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
      await pause(30)
    }
    const normal = await state()
    assert.equal(normal.phoneHref, 'tel:+73412770949')
    assert.equal(normal.callbackHref, 'tel:+73412770949')
    await move('.header__phone')
    const fromPhone = await state()
    assert.notEqual(fromPhone.callbackColor, normal.callbackColor)
    await move('.header__callback')
    const fromText = await state()
    assert.equal(fromText.callbackColor, fromPhone.callbackColor)
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 100, y: 100 })
    assert.equal((await state()).callbackColor, normal.callbackColor)
  } finally {
    if (browser) {
      await browser.send('Browser.close')
      browser.socket.close()
    }
    await server.close()
    await pause(100)
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
