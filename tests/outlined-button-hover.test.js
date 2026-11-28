import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

test('outlined detail and route actions use the Figma translucent-blue hover', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-outline-hover-'))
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
    const read = async (expression) => {
      const response = await send('Runtime.evaluate', { expression, returnByValue: true })
      if (response.result?.exceptionDetails) throw new Error(response.result.exceptionDetails.text)
      return response.result?.result?.value
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 900, deviceScaleFactor: 1, mobile: false })
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'hover', value: 'hover' }] })
    for (const [page, selectors] of [
      ['index.html', ['.services__more[href]', '.about__more', '.contacts__route--yandex', '.contacts__route--google']],
      ['about.html', ['.about-service__more', '.vacancies__more', '.contacts__route--yandex']]
    ]) {
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}${page}` })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        if (await read(`document.readyState === 'complete' && document.fonts.status === 'loaded' && !!document.querySelector(${JSON.stringify(selectors.at(-1))})`)) break
        await pause(50)
      }
      assert.equal(await read("matchMedia('(hover: hover)').matches"), true)
      for (const selector of selectors) {
        const point = await read(`(() => {
          const element = document.querySelector(${JSON.stringify(selector)})
          if (!element) return null
          element.scrollIntoView({ block: 'center' })
          const rect = element.getBoundingClientRect()
          return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        })()`)
        assert.ok(point, `${page} ${selector}`)
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 })
        const state = () => read(`(() => {
          const element = document.querySelector(${JSON.stringify(selector)})
          const style = getComputedStyle(element)
          const rect = element.getBoundingClientRect()
          return { background: style.backgroundColor, color: style.color, border: style.borderTopColor, width: rect.width, height: rect.height }
        })()`)
        const normal = await state()
        assert.equal(normal.color, 'rgb(18, 59, 99)', `${page} ${selector}`)
        assert.equal(normal.border, 'rgb(18, 59, 99)', `${page} ${selector}`)
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
        const hover = await state()
        assert.equal(hover.background, 'rgba(18, 59, 99, 0.1)', `${page} ${selector}`)
        assert.equal(hover.color, normal.color, `${page} ${selector}`)
        assert.equal(hover.border, normal.border, `${page} ${selector}`)
        assert.equal(hover.width, normal.width, `${page} ${selector}`)
        assert.equal(hover.height, normal.height, `${page} ${selector}`)
      }
    }
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
