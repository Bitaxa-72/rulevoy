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

test('carousel arrows are white normally and turn blue on hover', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-carousel-controls-test-'))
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
      return response.result?.result?.value
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 900, deviceScaleFactor: 1, mobile: false })
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'hover' }] })
    await send('Page.navigate', { url: server.resolvedUrls.local[0] })
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await evaluate("document.querySelectorAll('.customer-reviews__next').length === 1 && document.fonts.status === 'loaded'")) break
      await pause(50)
    }
    assert.equal(await evaluate("matchMedia('(hover: hover)').matches"), true)
    for (const component of ['certificates', 'video-reviews', 'customer-reviews', 'equipment', 'completed-works']) {
      if (component === 'equipment') {
        await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}about.html` })
        for (let attempt = 0; attempt < 100; attempt += 1) {
          if (await evaluate("document.querySelectorAll('.equipment__next').length === 1 && document.fonts.status === 'loaded'")) break
          await pause(50)
        }
      }
      if (component === 'completed-works') {
        await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}service.html` })
        for (let attempt = 0; attempt < 100; attempt += 1) {
          if (await evaluate("document.querySelectorAll('.completed-works__next').length === 1 && document.fonts.status === 'loaded'")) break
          await pause(50)
        }
      }
      for (const direction of ['previous', 'next']) {
        const selector = `.${component}__${direction}`
        const baseline = await evaluate(`(() => { const button = document.querySelector('${selector}'); const style = getComputedStyle(button); const icon = button.querySelector('img'); return { background: style.backgroundColor, border: style.borderTopColor, iconSource: icon.currentSrc, iconFilter: getComputedStyle(icon).filter, nextSource: document.querySelector('.${component}__next img').currentSrc } })()`)
        assert.equal(baseline.background, 'rgb(255, 255, 255)', `${selector} should be white before hover`)
        assert.equal(baseline.border, 'rgba(0, 0, 0, 0.6)')
        assert.equal(baseline.iconSource, baseline.nextSource, `${selector} should use the same blue arrow asset`)
        assert.match(await (await fetch(baseline.iconSource)).text(), /fill="#123b63"/)
        assert.equal(baseline.iconFilter, 'none')
        const point = await evaluate(`(() => { const button = document.querySelector('${selector}'); button.scrollIntoView({ block: 'center' }); const rect = button.getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } })()`)
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
        let hover
        for (let attempt = 0; attempt < 20; attempt += 1) {
          hover = await evaluate(`(() => { const button = document.querySelector('${selector}'); const style = getComputedStyle(button); return { background: style.backgroundColor, border: style.borderTopColor, iconFilter: getComputedStyle(button.querySelector('img')).filter, hovered: button.matches(':hover'), target: document.elementFromPoint(${point.x}, ${point.y})?.className } })()`)
          if (hover.background === 'rgb(18, 59, 99)' && hover.iconFilter === 'brightness(0) invert(1)') break
          await pause(50)
        }
        assert.equal(hover.background, 'rgb(18, 59, 99)', `${selector} should be blue on hover: ${JSON.stringify(hover)}`)
        assert.equal(hover.border, 'rgb(18, 59, 99)')
        assert.equal(hover.iconFilter, 'brightness(0) invert(1)', `${selector} icon should turn white on hover`)
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 })
        await pause(220)
      }
    }
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
