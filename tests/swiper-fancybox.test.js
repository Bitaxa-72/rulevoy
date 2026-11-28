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

test('Swiper moves every multi-card gallery and certificates open in Fancybox', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-swiper-test-'))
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
      if (response.result?.exceptionDetails) throw new Error(response.result.exceptionDetails.text)
      return response.result?.result?.value
    }
    const navigate = async (page, component) => {
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}${page}` })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (await evaluate(`document.querySelector('.${component}__viewport')?.swiper?.initialized`)) return
        await pause(50)
      }
      assert.fail(`${component} did not initialize`)
    }

    await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 900, deviceScaleFactor: 1, mobile: false })
    await navigate('index.html', 'certificates')
    assert.ok(await evaluate(`(() => {
      const section = document.querySelector('.certificates')
      const heading = section.querySelector('.certificates__heading').getBoundingClientRect()
      const card = section.querySelector('.certificates__card.swiper-slide-active').getBoundingClientRect()
      return card.top - heading.bottom >= 39 && document.documentElement.scrollWidth <= innerWidth
    })()`), 'certificates retain their heading gap and do not overflow the page')
    const before = await evaluate(`document.querySelector('.certificates__viewport').swiper.realIndex`)
    await evaluate(`document.querySelector('.certificates__next').click()`)
    await pause(500)
    const after = await evaluate(`document.querySelector('.certificates__viewport').swiper.realIndex`)
    assert.notEqual(after, before, 'certificate arrow advances Swiper')
    await evaluate(`document.querySelector('.certificates__card.swiper-slide-active .certificates__visual').click()`)
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await evaluate(`!!document.querySelector('.fancybox__container')`)) break
      await pause(50)
    }
    assert.ok(await evaluate(`!!document.querySelector('.fancybox__container')`), 'Fancybox opens from a certificate')
    assert.equal(await evaluate(`document.querySelector('.fancybox__container [data-fancybox-pages]')?.textContent.trim()`), '6', 'Fancybox contains all six certificates')
    assert.equal(await evaluate(`document.querySelector('.fancybox__container [data-fancybox-page]')?.textContent.trim()`), '2', 'Fancybox starts at the clicked certificate')

    await send('Emulation.setDeviceMetricsOverride', { width: 402, height: 874, deviceScaleFactor: 1, mobile: true })
    await send('Emulation.setTouchEmulationEnabled', { enabled: true })
    for (const [page, component] of [
      ['index.html', 'certificates'],
      ['index.html', 'video-reviews'],
      ['index.html', 'customer-reviews'],
      ['multimedia.html', 'multimedia-gallery'],
      ['about.html', 'equipment'],
      ['service.html', 'service-cards']
    ]) {
      await navigate(page, component)
      const start = await evaluate(`(() => {
        const viewport = document.querySelector('.${component}__viewport')
        viewport.scrollIntoView({ block: 'center' })
        const rect = viewport.getBoundingClientRect()
        return { x: rect.left + Math.min(220, rect.width - 30), y: rect.top + Math.min(100, rect.height / 2), index: viewport.swiper.realIndex }
      })()`)
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: start.x, y: start.y }] })
      for (let step = 1; step <= 6; step += 1) {
        await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x - step * 30, y: start.y }] })
      }
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await pause(500)
      const end = await evaluate(`document.querySelector('.${component}__viewport').swiper.realIndex`)
      assert.notEqual(end, start.index, `${component} advances on touch`)
      if (component === 'multimedia-gallery') assert.equal(await evaluate(`!!document.querySelector('.fancybox__container')`), false, 'swiping photos does not open Fancybox')
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'), `${component} has no horizontal page overflow`)
    }
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
