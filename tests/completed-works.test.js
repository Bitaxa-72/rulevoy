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

test('completed works uses the real before/after photographs and is mounted after the description', async () => {
  const page = await readFile(join(root, 'service.html'), 'utf8')
  const component = await readFile(join(root, 'assets/components/completed-works/completed-works.html'), 'utf8')
  assert.match(page, /data-component="service-description"[\s\S]*data-component="completed-works"/)
  assert.match(component, /ВЫПОЛНЕННЫЕ РАБОТЫ/)
  assert.match(component, /Слесарный ремонт автомобиля/)
  assert.match(component, /Капитальный ремонт ГБЦ, ВАЗ 2115/)
  assert.match(component, /Уточняйте у мастера СТО/)
  assert.match(component, /before-desktop\.png/)
  assert.match(component, /after-desktop\.png/)
  assert.match(component, /ДО/)
  assert.match(component, /ПОСЛЕ/)
})

test('completed works matches desktop and mobile layout without overflow', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-completed-works-'))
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
    const inspect = async (width) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false })
      await send('Page.navigate', { url: `${server.resolvedUrls.local[0]}service.html` })
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const result = await evaluate(`(() => {
          const section = document.querySelector('.completed-works')
          if (!section || document.fonts.status !== 'loaded' || ![...section.querySelectorAll('img')].every((image) => image.complete)) return null
          const box = (selector) => {
            const element = section.querySelector(selector)
            const rect = element.getBoundingClientRect()
            return { x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height }
          }
          return {
            section: box('.completed-works__heading'),
            descriptionBottom: (() => { const rect = document.querySelector('.service-description').getBoundingClientRect(); return rect.bottom + scrollY })(),
            info: box('.completed-works__info'),
            before: box('.completed-works__photo--before'),
            after: box('.completed-works__photo--after'),
            controls: box('.completed-works__controls'),
            imageReady: [...section.querySelectorAll('.completed-works__image')].every((image) => image.naturalWidth > 0),
            viewport: document.documentElement.clientWidth,
            pageWidth: document.documentElement.scrollWidth,
            previous: section.querySelector('.completed-works__previous').getAttribute('aria-label'),
            next: section.querySelector('.completed-works__next').getAttribute('aria-label')
          }
        })()`)
        if (result) return result
        await pause(50)
      }
      assert.fail(`Completed works loaded at ${width}px`)
    }
    const desktop = await inspect(1920)
    assert.deepEqual([desktop.section.x, Math.round(desktop.section.y), desktop.info.x, Math.round(desktop.info.y), desktop.info.width, desktop.info.height], [130, 1388, 130, 1475, 538, 364])
    assert.deepEqual([desktop.before.x, desktop.before.width, desktop.before.height, desktop.after.x, desktop.after.width], [690, 540, 364, 1250, 540])
    assert.ok(desktop.imageReady)
    assert.ok(desktop.pageWidth <= desktop.viewport)
    assert.match(desktop.previous, /Предыдущ/)
    assert.match(desktop.next, /Следующ/)

    const mobile = await inspect(417)
    assert.deepEqual([mobile.section.x, Math.round(mobile.section.y - mobile.descriptionBottom), mobile.section.width, mobile.section.height], [20, 60, 239, 78])
    assert.deepEqual([mobile.info.x, Math.round(mobile.info.y - mobile.section.y), mobile.info.width, mobile.info.height], [20, 104, 362, 330])
    assert.deepEqual([mobile.before.x, Math.round(mobile.before.y - mobile.section.y), mobile.before.width, mobile.before.height], [20, 454, 362, 241])
    assert.deepEqual([mobile.after.x, Math.round(mobile.after.y - mobile.section.y), mobile.after.width, mobile.after.height], [20, 707, 362, 241])
    assert.deepEqual([mobile.controls.x, Math.round(mobile.controls.y - mobile.section.y), mobile.controls.width, mobile.controls.height], [147, 968, 108, 47])
    assert.ok(mobile.imageReady)
    assert.ok(mobile.pageWidth <= mobile.viewport)

    await evaluate(`(() => {
      const track = document.querySelector('.completed-works__track')
      const second = track.firstElementChild.cloneNode(true)
      second.setAttribute('aria-label', 'Следующая работа')
      track.append(second)
      track.querySelectorAll('.completed-works__slide').forEach((slide) => slide.classList.add('swiper-slide'))
      track.closest('.completed-works__viewport').swiper.update()
      document.querySelector('.completed-works__next').click()
      return track.closest('.completed-works__viewport').swiper.realIndex
    })()`)
    await pause(450)
    assert.equal(await evaluate("document.querySelector('.completed-works__viewport').swiper.realIndex"), 1)
    await evaluate("document.querySelector('.completed-works__previous').click()")
    await pause(450)
    assert.equal(await evaluate("document.querySelector('.completed-works__viewport').swiper.realIndex"), 0)

    for (const width of [320, 375, 576, 768, 1200]) {
      const frame = await inspect(width)
      assert.ok(frame.pageWidth <= frame.viewport, `${width}px horizontal overflow`)
      assert.ok(frame.info.y >= frame.section.y + frame.section.height, `${width}px overlap`)
    }
  } finally {
    if (socket?.readyState === WebSocket.OPEN) socket.close()
    if (chrome && !chrome.killed) chrome.kill()
    await server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})
