import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const pause = (duration) => new Promise((resolve) => setTimeout(resolve, duration))

test('warranty references across existing pages open the guarantees page', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-crosslinks-'))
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
    for (const [page, selector] of [
      ['index.html', '.hero__benefit--warranty a'],
      ['index.html', '.about__guarantee-link'],
      ['about.html', '.about-service__guarantee-link'],
      ['service.html', '.service-description__guarantee-link']
    ]) {
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}${page}` })
      let link
      for (let attempt = 0; attempt < 100; attempt += 1) {
        link = await evaluate(`(() => {
          const anchor = document.querySelector(${JSON.stringify(selector)})
          if (!anchor) return null
          return { href: anchor.getAttribute('href'), text: anchor.textContent.trim() }
        })()`)
        if (link) break
        await pause(50)
      }
      assert.ok(link, `${page} ${selector}`)
      assert.equal(link.href, './guarantees.html')
      assert.match(link.text, /Гаранти|гаранти/)
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`)
      let destination
      for (let attempt = 0; attempt < 100; attempt += 1) {
        destination = await evaluate(`location.pathname.endsWith('/guarantees.html') && document.querySelector('main h1')?.textContent.trim()`)
        if (destination) break
        await pause(50)
      }
      assert.equal(destination, 'Гарантии', `${page} ${selector} did not open guarantees`)
    }
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
