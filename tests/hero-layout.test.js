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

async function connectToChrome(profile) {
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

async function measureHero(send, url, width) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 1050, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url })

  for (let attempt = 0; attempt < 100; attempt += 1) {
    const response = await send('Runtime.evaluate', {
      expression: `(() => {
        const hero = document.querySelector('.hero')
        const image = document.querySelector('.hero__image')
        if (!hero || !image?.complete || !image.naturalWidth || document.fonts.status !== 'loaded') return null
        const rect = (selector) => {
          const { left, right, top, bottom, width, height } = document.querySelector(selector).getBoundingClientRect()
          return { left, right, top, bottom, width, height }
        }
        return {
          viewport: innerWidth,
          scrollWidth: hero.scrollWidth,
          pageScrollWidth: document.documentElement.scrollWidth,
          hero: rect('.hero'),
          media: rect('.hero__media'),
          image: rect('.hero__image'),
          naturalRatio: image.naturalWidth / image.naturalHeight,
          radius: parseFloat(getComputedStyle(document.querySelector('.hero__media')).borderTopLeftRadius),
          overflow: getComputedStyle(document.querySelector('.hero__media')).overflow,
          title: rect('.hero__title'),
          description: rect('.hero__description'),
          services: rect('.hero__button--services'),
          video: rect('.hero__button--video'),
          benefits: rect('.hero__benefits'),
          awards: rect('.hero__awards')
        }
      })()`,
      returnByValue: true
    })
    const result = response.result?.result?.value
    if (result) return result
    await pause(50)
  }
  assert.fail('Hero became available in the browser')
}

test('hero preserves the photo ratio and clips it inside rounded corners at every width', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-hero-test-'))
  const server = await createServer({ root: projectRoot, server: { host: '127.0.0.1', port: 0 } })
  let browser

  try {
    await server.listen()
    browser = await connectToChrome(profile)
    const url = server.resolvedUrls.local[0]
    const layouts = []
    for (const width of [1920, 1599, 1440, 1080, 901, 900, 768, 650, 577, 576, 402, 381, 380, 350, 320]) {
      layouts.push(await measureHero(browser.send, url, width))
    }
    for (const layout of layouts) {
      assert.ok(Math.abs(layout.image.width / layout.image.height - layout.naturalRatio) < 0.01, `${layout.viewport}px distorted photo: ${JSON.stringify(layout)}`)
      assert.equal(layout.overflow, 'hidden', `${layout.viewport}px photo is not clipped`)
      assert.ok(layout.radius >= 10, `${layout.viewport}px rounded corners are missing`)
      assert.ok(layout.scrollWidth <= layout.hero.width + 1, `${layout.viewport}px hero scrolling: ${JSON.stringify(layout)}`)
      assert.ok(layout.pageScrollWidth <= layout.viewport, `${layout.viewport}px page scrolling: ${JSON.stringify(layout)}`)
      for (const part of [layout.title, layout.description, layout.services, layout.video, layout.benefits, layout.awards]) {
        assert.ok(part.left >= layout.hero.left - 1 && part.right <= layout.hero.right + 1, `${layout.viewport}px hero content escapes horizontally: ${JSON.stringify(layout)}`)
        assert.ok(part.top >= layout.hero.top - 1 && part.bottom <= layout.hero.bottom + 1, `${layout.viewport}px hero content escapes vertically: ${JSON.stringify(layout)}`)
      }
      const badgesOverlap = layout.benefits.left < layout.awards.right && layout.benefits.right > layout.awards.left && layout.benefits.top < layout.awards.bottom && layout.benefits.bottom > layout.awards.top
      assert.equal(badgesOverlap, false, `${layout.viewport}px benefits overlap awards: ${JSON.stringify(layout)}`)
      assert.ok(layout.description.top >= layout.title.bottom, `${layout.viewport}px description overlaps title: ${JSON.stringify(layout)}`)
      assert.ok(layout.services.top >= layout.description.bottom + 8, `${layout.viewport}px action overlaps description: ${JSON.stringify(layout)}`)
      assert.ok(layout.benefits.top >= layout.video.bottom + 8, `${layout.viewport}px benefits overlap actions: ${JSON.stringify(layout)}`)
    }
    const mobile = layouts.find((layout) => layout.viewport === 402)
    assert.ok(Math.abs(mobile.hero.height - 783) < 1, `402px hero height: ${JSON.stringify(mobile)}`)
    assert.ok(Math.abs(mobile.title.left - mobile.hero.left - 20) < 1, `402px title left: ${JSON.stringify(mobile)}`)
    assert.ok(Math.abs(mobile.title.top - mobile.hero.top - 50) < 1, `402px title top: ${JSON.stringify(mobile)}`)
    assert.ok(Math.abs(mobile.services.top - mobile.hero.top - 335) < 1, `402px primary action: ${JSON.stringify(mobile)}`)
    assert.ok(Math.abs(mobile.video.top - mobile.hero.top - 408) < 1, `402px secondary action: ${JSON.stringify(mobile)}`)
    assert.ok(Math.abs(mobile.benefits.top - mobile.hero.top - 535) < 1, `402px benefits: ${JSON.stringify(mobile)}`)
    assert.ok(Math.abs(mobile.awards.top - mobile.hero.top - 560) < 1, `402px awards: ${JSON.stringify(mobile)}`)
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

test('hero action hover states match the Figma variants', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'rulevoy-hero-hover-test-'))
  const server = await createServer({ root: projectRoot, server: { host: '127.0.0.1', port: 0 } })
  let browser

  try {
    await server.listen()
    browser = await connectToChrome(profile)
    await measureHero(browser.send, server.resolvedUrls.local[0], 1920)
    const read = async (expression) => {
      const response = await browser.send('Runtime.evaluate', { expression, returnByValue: true })
      return response.result?.result?.value
    }
    const state = (selector) => read(`(() => {
      const style = getComputedStyle(document.querySelector('${selector}'))
      return { background: style.backgroundColor, color: style.color, border: style.borderTopColor, duration: style.transitionDuration }
    })()`)
    const move = async (selector) => {
      const point = await read(`(() => {
        const rect = document.querySelector('${selector}').getBoundingClientRect()
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      })()`)
      await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
      await pause(30)
    }
    const normalServices = await state('.hero__button--services')
    const normalVideo = await state('.hero__button--video')
    assert.ok(normalServices.duration.includes('0.18s'))
    assert.ok(normalVideo.duration.includes('0.18s'))
    await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await move('.hero__button--services')
    assert.equal((await state('.hero__button--services')).background, 'rgb(161, 57, 3)')
    await move('.hero__button--video')
    assert.equal((await state('.hero__button--services')).background, 'rgb(199, 69, 0)')
    const video = await state('.hero__button--video')
    assert.equal(video.background, 'rgba(255, 255, 255, 0.8)')
    assert.equal(video.color, 'rgb(0, 0, 0)')
    assert.equal(video.border, 'rgba(0, 0, 0, 0)')
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 100, y: 100 })
    const resetVideo = await state('.hero__button--video')
    assert.equal(resetVideo.background, 'rgba(0, 0, 0, 0)')
    assert.equal(resetVideo.color, 'rgb(255, 255, 255)')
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
